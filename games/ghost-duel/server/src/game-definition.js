/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 *
 * 部屋には参加者・シード・操作の記録（並べ方も操作の1つ）だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 各席には、その席から見えるビュー（createGameView）だけを送る。盤の上の相手の駒の正体は、終局まで送らない。ビューにはシードも入れない
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, cpuActor, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const level = levelSettings(normalizeLevel);

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: level,

    // 先手は、シードで決まる
    create: ({ players, settings, random }) => new Game(level.players(players, settings), { seed: Math.floor(random() * 2 ** 32) }),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            // 操作の中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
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
        return Number.isInteger(game.winner) ? { winners: [game.winner] } : { draw: true };
    },

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game, cpuActor(game)),
        progress: (game) => game.commands.length
    },

    leaveEffect: 'lose',
    onPlayerGone: level.takeover()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
