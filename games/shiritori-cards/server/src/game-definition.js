/**
 * オンライン対戦のゲームの定義（netplay-kit の形）
 * - 言葉の早い者勝ちは、サーバーに届いた順。場が替わったあとに届いたものは、場の番号が合わずに断る
 * - CPU の答える時間は、サーバーの時刻（since）から測り、期限（deadline）を過ぎた最初のメッセージで打つ
 * - 端末には、ほかの人の手札・山の並び・時刻を送らない
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, HAND_SIZES, PLAYER_COMMANDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuNext, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const profileOf = (game) => PROFILES[normalizeLevel(game.options.cpuLevel)];
const humansPassed = (game) => game.players.every((p) => p.isCPU || game.passed[p.id]);

// 操作して、場の字が替わったら時刻を覚える
function act(game, now, run) {
    const field = game.fieldId;
    const ok = run();
    if (ok && game.fieldId !== field) game.since = now;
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
        defaults: () => ({ handSize: HAND_SIZES[0], cpuLevel: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            return { handSize: HAND_SIZES.includes(next.handSize) ? next.handSize : current?.handSize ?? HAND_SIZES[0], cpuLevel: normalizeLevel(next.cpuLevel) };
        }
    },

    create: ({ players, settings, random, now }) => Object.assign(new Game(
        players.map((p) => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), handSize: settings?.handSize, cpuLevel: normalizeLevel(settings?.cpuLevel) }
    ), { since: now ?? 0 }),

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
            const clean = { type: command.type, field: command.field };
            if (command.type === 'say') clean.word = String(command.word ?? '').slice(0, 30);
            if (!act(game, now(), () => game.applyCommand(seat, clean))) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() ? { winners: game.winners } : null),

    // 人が全員「むり」を出したら、CPU は待たずに答える
    cpu: {
        needsStep: (game) => !game.isOver() && humansPassed(game) && cpuNext(game, profileOf(game)) !== null,
        step: (game, { now } = {}) => act(game, now ?? 0, () => runCpuStep(game, cpuNext(game, profileOf(game))?.seat, profileOf(game))),
        progress: (game) => game.commands.length
    },

    deadline: (game) => {
        const next = game.isOver() ? null : cpuNext(game, profileOf(game));
        return next ? (game.since ?? 0) + next.wait : null;
    },
    onDeadline: (ctx) => {
        const next = cpuNext(ctx.game, profileOf(ctx.game));
        if (next) act(ctx.game, ctx.now(), () => runCpuStep(ctx.game, next.seat, profileOf(ctx.game)));
    },

    onPlayerGone: (ctx, info) => {
        takeOver(ctx, info);
        ctx.game.since = ctx.now();
    }
};
