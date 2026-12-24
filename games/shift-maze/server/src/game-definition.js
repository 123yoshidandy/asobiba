/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・シード・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各プレイヤーには、そのプレイヤーから見える状態（ビュー）だけを送る。ねらいの宝は本人にだけ送る
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COUNT_OPTIONS, normalizeCount } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { cpuTakesOver } from 'netplay-kit/server/cpu-takes-over.js';

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    maxSpectators: 8,

    settings: {
        defaults: () => ({ level: 'normal', treasures: 'normal' }),
        validate: (patch, current) => {
            const next = { ...current, ...patch };
            if (typeof next.level !== 'string') throw new Error('CPU の強さが正しくありません');
            if (!COUNT_OPTIONS.includes(next.treasures)) throw new Error('宝の数が正しくありません');
            return { level: normalizeLevel(next.level), treasures: normalizeCount(next.treasures) };
        }
    },

    create: ({ players, settings, random }) => new Game(
        players.map((p) => ({ name: p.name, isCPU: !!p.isCPU })),
        { seed: Math.floor(random() * 2 ** 32), treasures: settings?.treasures, cpuLevel: normalizeLevel(settings?.level) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || command.type !== 'turn') return reject('今はその操作はできません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),
    result: (game) => (game.winners.length === 0 ? null : game.winners.length === game.players.length ? { draw: true } : { winners: [...game.winners] }),

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける（ルールは CPU かどうかを見ないので、再現はずれない）
    onPlayerGone: cpuTakesOver()
};
