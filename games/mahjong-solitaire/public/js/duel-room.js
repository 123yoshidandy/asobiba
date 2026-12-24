/**
 * 早解き（race）の定義に、交互に取る対戦（duel）を足す。どちらかは部屋の設定 play で決まる
 */

import { createDuel, applyTake, turnOf, chooseTake, visibleTiles } from './duel.js';
import { normalizeCpuLevel } from './solo-race/solo-race.js';

const isDuel = (game) => game.mode === 'duel';

export function createDuelRoom({ GameError, race }) {
    return {
        ...race,
        settings: {
            defaults: () => ({ ...race.settings.defaults(), play: 'race' }),
            validate(patch, current) {
                const { play = 'race' } = { ...current, ...patch };
                if (play !== 'race' && play !== 'duel') throw new GameError('対戦の形を選んでください');
                const { play: _, ...before } = current;
                const { play: __, ...change } = patch;
                return { ...race.settings.validate(change, before), play };
            }
        },

        canStart: (lobby) => (lobby.settings?.play === 'duel' && lobby.players.filter(p => !p.left).length !== 2 ? '交互に取る対戦は、2人で遊びます' : race.canStart?.(lobby) ?? null),

        create(context) {
            const { players, settings, random, now } = context;
            if (settings.play !== 'duel') return race.create(context);
            if (players.length !== 2) throw new GameError('交互に取る対戦は、2人で遊びます');
            return {
                ...createDuel({ seed: Math.floor(random() * 2 ** 31), layout: settings.layout, first: random() < 0.5 ? 0 : 1 }),
                startAt: now,
                players: players.map(p => ({ name: p.name, isCPU: Boolean(p.isCPU), cpuLevel: normalizeCpuLevel(settings.cpuLevel) }))
            };
        },

        // 下に隠れた牌の絵柄と、並びを作れるシードは送らない
        view(game, seat) {
            if (!isDuel(game)) return race.view(game, seat);
            const { players, seed, ...state } = game;
            return structuredClone({ ...state, tiles: visibleTiles(game), seat, names: players.map(p => p.name) });
        },

        actions: {
            command(ctx) {
                const { game, seat, message } = ctx;
                if (!isDuel(game)) return race.actions.command(ctx);
                if (game.over) return ctx.ignore();
                if (turnOf(game) !== seat) return ctx.reject('あなたの番ではありません');
                const { type, a, b } = message.command ?? {};
                const result = applyTake(game, { type, a, b });
                if (!result.ok) return ctx.reject(result.error);
            }
        },

        isOver: (game) => (isDuel(game) ? game.over : race.isOver(game)),
        result: (game) => (isDuel(game) ? { ranks: [0, 1].map(seat => (game.winner === seat ? 1 : 2)) } : race.result(game)),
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
            needsStep: (game, room) => (isDuel(game) ? !game.over && game.players[turnOf(game)].isCPU : race.cpu.needsStep(game, room)),
            step(game, context) {
                if (!isDuel(game)) return race.cpu.step(game, context);
                if (game.over) return false;
                return applyTake(game, chooseTake(game, game.players[turnOf(game)].cpuLevel)).ok;
            },
            progress: (game) => game.commands.length
        }
    };
}
