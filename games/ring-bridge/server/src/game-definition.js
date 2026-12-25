/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 隠す情報も乱数もない。先手の席は create に渡される firstSeat（毎回ランダム）で決まる。交換の決まりを使うと、2手目に席の色が入れ替わる。待った（1手戻す）は、ローカルの対戦だけにする
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { BOARD_CHOICES, SWAP_CHOICES } from '../../public/js/rules.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const boardOf = (value) => (BOARD_CHOICES.includes(value) ? value : BOARD_CHOICES[0]);
const swapOf = (value) => (SWAP_CHOICES.includes(value) ? value : SWAP_CHOICES[0]);
// 部屋の設定：CPU の強さと、盤の大きさ・交換の決まり
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ board: BOARD_CHOICES[0], swap: SWAP_CHOICES[0] }),
        validate: (patch, current) => ({ board: boardOf(patch?.board ?? current?.board), swap: swapOf(patch?.swap ?? current?.swap) })
    }
});

const definition = {
    perfectInformation: true,
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,
    settings: level,

    create: ({ players, settings, firstSeat }) => new Game(level.players(players, settings), { firstSeat: firstSeat ?? 0, board: boardOf(settings?.board), swap: swapOf(settings?.swap) }),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            // 中身の検証と、記録する項目の絞り込みは Game.applyCommand が行う（断るときは状態を変えない）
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
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU（ロビーで選んだ強さ）が代わりに続ける
    onPlayerGone: level.takeover()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
