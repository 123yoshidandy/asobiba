/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・オプション（コースの種を含む）・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 隠す情報はない。ビューにはコースの形を入れ、種は入れない
 */

import Game, { MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { LENGTH_CHOICES } from '../../public/js/rules.js';

const lengthOf = (value) => (LENGTH_CHOICES.includes(value) ? value : 'standard');
// 部屋の設定：CPU の強さと、コースの長さ
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ length: 'standard' }),
        validate: (patch, current) => ({ length: lengthOf(patch?.length ?? current?.length) })
    }
});

const definition = {
    minPlayers: 2,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,
    settings: level,

    create: ({ players, settings, firstSeat, random }) => new Game(level.players(players, settings), {
        seed: Math.floor(random() * 2 ** 32), length: lengthOf(settings?.length), firstSeat: firstSeat ?? 0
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
        return game.winners.length ? { winners: [...game.winners] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 切断や退出で空いた席は、CPU（ロビーで選んだ強さ）が代わりに走る
    onPlayerGone: level.takeover()
};

export default definition;
