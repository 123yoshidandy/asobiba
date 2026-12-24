/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ビューにシードは入れない（先の目が分かってしまうため）
 *
 * 持ち時間は1回の操作ごとに、サーバーの時刻で数える。時間切れは timeout の操作として記録し、1手だけ代わりに進める
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, PLAYER_COMMANDS, TURN_MS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel, PROFILES } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',

    settings: {
        defaults: () => ({ cpuLevel: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.cpuLevel !== 'string') throw new Error('CPU の強さが正しくありません');
            return { cpuLevel: normalizeLevel(next.cpuLevel) };
        }
    },

    create: ({ players, settings, random, now }) => new Game(
        players.map(p => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), cpuLevel: normalizeLevel(settings?.cpuLevel), turnMs: TURN_MS, startAt: now }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject, now }) {
            // timeout は端末からは受けない。操作の時刻（at）は、サーバーの時刻にする
            const command = message?.command;
            if (!command || typeof command !== 'object' || !PLAYER_COMMANDS.includes(command.type)) return reject('今はその操作はできません');
            if (!game.applyCommand(seat, { ...command, at: now() })) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.isOver() && game.winners.length > 0 ? { winners: [...game.winners] } : null),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game, { now }) => runCpuStep(game, cpuActors(game)[0], PROFILES[normalizeLevel(game.options.cpuLevel)], { at: now }),
        progress: (game) => game.commands.length
    },

    deadline: (game) => (game.waitingHumans().length > 0 ? game.deadline : null),

    onDeadline(ctx) {
        const seats = ctx.game.waitingHumans();
        if (seats.length === 0 || !ctx.game.applyCommand(null, { type: 'timeout', seats, at: ctx.now() })) ctx.ignore();
    },

    onPlayerGone: cpuTakesOver()
};
