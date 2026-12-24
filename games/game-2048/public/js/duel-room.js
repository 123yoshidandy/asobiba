/**
 * 早解き（race）の定義に、置く側と動かす側の対戦（duel）を足す。どちらかは部屋の設定 play で決まる
 * 隠す情報はないので、全員に同じ局面を配る（席だけが違う）
 */

import { createDuel, applyDuel, actorOf, chooseDuel } from './duel.js';
import { normalizeCpuLevel } from './solo-race/solo-race.js';

const isDuel = (game) => game.mode === 'duel';

export function createDuelRoom({ GameError, race }) {
    const names = (game) => game.players.map(p => p.name);
    return {
        ...race,
        settings: {
            defaults: () => ({ ...race.settings.defaults(), play: 'race' }),
            validate(patch, current) {
                const { play = 'race', ...rest } = { ...current, ...patch };
                if (play !== 'race' && play !== 'duel') throw new GameError('対戦の形を選んでください');
                const { play: _, ...before } = current;
                const { play: __, ...change } = patch;
                if (play === 'duel') {
                    if (change.variant && change.variant !== 'classic') throw new GameError('置く側と動かす側の対戦は、4×4の2048だけです');
                    return { ...race.settings.validate({ ...change, variant: 'classic', level: 'normal' }, before), play };
                }
                return { ...race.settings.validate(change, rest.cpuLevel ? before : current), play };
            }
        },

        canStart: (lobby) => (lobby.settings?.play === 'duel' && lobby.players.filter(p => !p.left).length !== 2 ? '置く側と動かす側の対戦は、2人で遊びます' : race.canStart?.(lobby) ?? null),

        create(context) {
            const { players, settings, random } = context;
            if (settings.play !== 'duel') return race.create(context);
            if (players.length !== 2) throw new GameError('置く側と動かす側の対戦は、2人で遊びます');
            return {
                ...createDuel({ seed: Math.floor(random() * 2 ** 31) }),
                mode: 'duel',
                players: players.map(p => ({ name: p.name, isCPU: Boolean(p.isCPU), cpuLevel: normalizeCpuLevel(settings.cpuLevel) }))
            };
        },

        view(game, seat) {
            if (!isDuel(game)) return race.view(game, seat);
            const { players, ...state } = game;
            return structuredClone({ ...state, seat, names: names(game) });
        },

        actions: {
            command(ctx) {
                const { game, seat, message } = ctx;
                if (!isDuel(game)) return race.actions.command(ctx);
                if (game.over) return ctx.ignore();
                if (actorOf(game) !== seat) return ctx.reject('あなたの番ではありません');
                const { type, i, value, dir } = message.command ?? {};
                const result = applyDuel(structuredClone(game), { type, i, value, dir });
                if (!result.ok) return ctx.reject(result.error);
                applyDuel(game, { type, i, value, dir });
            }
        },

        isOver: (game) => (isDuel(game) ? game.over : race.isOver(game)),
        result: (game) => (isDuel(game)
            ? { ranks: [0, 1].map(seat => (game.winner === -1 || game.winner === seat ? 1 : 2)) }
            : race.result(game)),
        deadline: (game) => (isDuel(game) ? null : race.deadline(game)),

        leaveEffect: (settings) => (settings?.play === 'duel' ? 'cpu' : race.leaveEffect),
        // 対戦の途中で抜けた席は、CPU が引き継ぐ
        onPlayerGone(ctx, info) {
            const { game } = ctx;
            if (!isDuel(game)) return race.onPlayerGone(ctx, info);
            const player = game.players[info.seat];
            if (game.over || !player || player.isCPU) return ctx.ignore();
            player.isCPU = true;
        },

        cpu: {
            needsStep: (game, room) => (isDuel(game) ? !game.over && game.players[actorOf(game)].isCPU : race.cpu.needsStep(game, room)),
            step(game, context) {
                if (!isDuel(game)) return race.cpu.step(game, context);
                if (game.over) return false;
                return applyDuel(game, chooseDuel(game, game.players[actorOf(game)].cpuLevel)).ok;
            },
            progress: (game) => game.commands.length
        }
    };
}
