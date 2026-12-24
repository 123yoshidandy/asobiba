/**
 * オンライン対戦のゲームの定義（netplay-kit の形）
 * - 取る・見送るは、サーバーに届いた順。時刻はサーバーの時計で付ける（始まりからのミリ秒）
 * - 字が出る・時間切れ・CPU の手は期限（deadline）にし、届いたメッセージ（端末の ping を含む）のたびに確かめる
 * - ビューに、シード・読んでいる歌の番号・まだ出ていない字・これから読む順番は入れない
 */

import Game, { MAX_PLAYERS, normalizeLevel, normalizeSize, normalizeSpeed } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { nextEvent, runUntil } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

const playersOf = (game) => game.players.map((p) => ({ name: p.name, isCPU: p.isCPU }));
const optionsOf = (game) => ({ seed: game.seed, mode: 'online', level: game.level, size: game.size, speed: game.speed });
const elapsed = (game, now) => Math.max(0, now - game.startedAt);
const settingsOf = (s) => ({ level: normalizeLevel(s?.level), size: normalizeSize(s?.size), speed: normalizeSpeed(s?.speed) });

export default {
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    maxSpectators: 8,
    stamps: ['👍', '😮', '😭', '🎉'],

    settings: {
        defaults: () => settingsOf({}),
        validate: (patch, current) => settingsOf({ ...current, ...patch })
    },

    create: ({ players, random, settings, now }) => {
        const game = new Game(players, { ...settingsOf(settings), seed: Math.floor(random() * 2 ** 32), mode: 'online' });
        game.startedAt = now;
        return game;
    },

    persist: (game) => ({ players: playersOf(game), options: optionsOf(game), commands: game.commands, startedAt: game.startedAt }),
    restore: (saved) => Object.assign(Game.replay(saved.players, saved.options, saved.commands), { startedAt: saved.startedAt }),

    view: (game, seat) => createGameView(game, seat),
    spectatorView: (game) => createGameView(game, null),

    actions: {
        command({ game, seat, message, reject, now }) {
            const command = message?.command;
            if (command?.type !== 'take' && command?.type !== 'pass') return reject('今はその操作はできません');
            const t = Math.max(elapsed(game, now()), game.lastT);
            const clean = command.type === 'take'
                ? { type: 'take', card: command.card, reading: command.reading, t }
                : { type: 'pass', reading: command.reading, t };
            if (!game.applyCommand(seat, clean)) return reject(game.lastError ?? '今はその操作はできません');
            // 人が全員見送ったときの CPU の手は、その場で打つ
            runUntil(game, t);
        }
    },

    isOver: (game) => game.isOver,
    result: (game) => (game.isOver ? { winners: game.winners() } : null),

    deadline: (game) => {
        const next = nextEvent(game);
        return next ? game.startedAt + next.due : null;
    },

    onDeadline(ctx) {
        const { game } = ctx;
        if (!runUntil(game, elapsed(game, ctx.now()))) ctx.ignore();
    },

    // 抜けた人の席は、CPU が代わりに続ける
    onPlayerGone: cpuTakesOver()
};
