/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 札の順は、サーバーが操作を受けた順だけで決める。ミスのあとは全員の準備に戻るので、直後に届いた札は断る
 * CPU の仲間の時間は、サーバーの時刻（since）から測り、期限（deadline）を過ぎた最初のメッセージで出す
 * 端末には時刻を送らない（待つ長さから CPU の札が分かるため）。端末は ping で確かめさせる
 * 人の手札がなくなったあとは、待たずに CPU の残りを続けて出す
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, LENGTHS, PLAYER_COMMANDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, cpuNext, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const profileOf = (game) => PROFILES[normalizeLevel(game.options.cpuLevel)];
const humanHolds = (game) => game.players.some(p => !p.isCPU && game.hands[p.id].length > 0);

// 操作して、場が動いたら時刻を覚える
function act(game, now, run) {
    const phase = game.phase;
    const pile = game.pile.length;
    const level = game.level;
    const ok = run();
    if (ok && (game.phase !== phase || game.pile.length !== pile || game.level !== level)) game.since = now;
    return ok;
}

const takeOver = cpuTakesOver();

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    maxSpectators: 8,
    rematch: 'host',

    settings: {
        defaults: () => ({ levels: LENGTHS[0], cpuLevel: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            return { levels: LENGTHS.includes(next.levels) ? next.levels : current?.levels ?? LENGTHS[0], cpuLevel: normalizeLevel(next.cpuLevel) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), levels: settings?.levels, cpuLevel: normalizeLevel(settings?.cpuLevel) }
    ),

    persist: (game) => ({ ...game.persist(), since: game.since ?? 0 }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { since: saved.since ?? 0 }),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

    actions: {
        command({ game, seat, message, reject, now }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            if (!act(game, now(), () => game.applyCommand(seat, command))) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() ? { coop: true, won: game.won } : null),

    cpu: {
        needsStep: (game) => (game.phase === 'ready' ? cpuActors(game).length > 0 : !humanHolds(game) && cpuNext(game) !== null),
        step: (game, { now } = {}) => act(game, now ?? 0, () => runCpuStep(game, cpuActors(game, profileOf(game))[0])),
        progress: (game) => game.commands.length
    },

    deadline: (game) => {
        const next = humanHolds(game) ? cpuNext(game, profileOf(game)) : null;
        return next ? (game.since ?? 0) + next.wait : null;
    },
    onDeadline: (ctx) => {
        const next = cpuNext(ctx.game, profileOf(ctx.game));
        if (next) act(ctx.game, ctx.now(), () => runCpuStep(ctx.game, next.seat));
    },

    onPlayerGone: (ctx, info) => {
        takeOver(ctx, info);
        ctx.game.since = ctx.now();
    }
};
