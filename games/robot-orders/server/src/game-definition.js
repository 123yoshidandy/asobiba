/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・設定・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ほかの人の手札と伏せた命令は、ビューに入れない。種も送らない
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, cpuActors, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeBoard, BOARD_IDS } from '../../public/js/boards.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// 部屋の設定：CPU の強さ・盤
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ board: BOARD_IDS[0] }),
        validate: (patch, current) => ({ board: normalizeBoard({ ...current, ...patch }.board) })
    }
});

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    rematch: 'host',
    settings: level,

    create: ({ players, settings, random }) => new Game(level.players(players, settings), {
        seed: Math.floor(random() * 2 ** 32), board: settings?.board
    }),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            const command = message?.command;
            if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) {
                return reject('今はその操作はできません');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    result: (game) => {
        if (!game.isOver()) return null;
        // 一部の人だけが同点なら、その人たちが1位で、ほかの人は負け（全員が同点なら引き分け）
        return game.winners.length < game.players.length ? { winners: [...game.winners] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => cpuActors(game).length > 0,
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 切断や退出で空いた席は、CPU（ロビーで選んだ強さ）が代わりに進む
    onPlayerGone: level.takeover()
};
