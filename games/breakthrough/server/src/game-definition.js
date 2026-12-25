/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 配備先のサーバーと、npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ブレイクスルーに隠す情報も乱数もない。橙が先手で、橙の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 *
 * ロビーの設定 size：'8'（8×8。既定）・'6'（6×6）。move：'pawn'（ふつう。既定）・'knight'（桂馬跳び）
 * swap：'off'（既定）・'on'（先手の1手目のあと、後手が先後の入れ替えを選べる）
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeSize } from '../../public/js/rules.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const SIZE_VALUES = ['8', '6'];
// 駒の動き。設定がない古い部屋は、ふつうの動き
const moveOf = (value) => (value === 'knight' ? 'knight' : 'pawn');
// 先後の入れ替え。設定がない古い部屋は、なし
const swapOf = (value) => (value === 'on' ? 'on' : 'off');

// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ size: '8', move: 'pawn', swap: 'off' }),
        validate: (patch, current) => ({ size: SIZE_VALUES.includes(String(patch?.size)) ? String(patch.size) : current?.size ?? '8', move: moveOf(patch && Object.hasOwn(patch, 'move') ? patch.move : current?.move), swap: swapOf(patch && Object.hasOwn(patch, 'swap') ? patch.swap : current?.swap) })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 先手（橙）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, settings, firstSeat }) => new Game(
        level.players(players, settings),
        { firstSeat: firstSeat ?? 0, size: normalizeSize(settings?.size), ...(moveOf(settings?.move) === 'knight' ? { knight: true } : {}), ...(swapOf(settings?.swap) === 'on' ? { swap: true } : {}) }
    ),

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

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に自分で部屋を出たら負け（部屋の側で終える）
    leaveEffect: 'lose',

    // 切断したまま替えられた席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};

// ロビーの設定に持ち時間を足し、サーバーの時計で判定する（clock-kit.js）
export default withClockDefinition(definition, FISCHER_PRESETS);
