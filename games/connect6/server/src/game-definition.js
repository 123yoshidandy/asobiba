/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * 配備先のサーバーと、npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * コネクト6に隠す情報も乱数もない。黒（先手）の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 * 1回の手番の石（最初の1回は1個、そのあとは2個）は、place の1操作でまとめて受ける
 *
 * ロビーの設定 size：'15'（15×15。既定）・'19'（19×19）
 * ロビーの設定 swap：'off'（既定）・'on'（黒の最初の1個のあと、白が色を入れ替えられる。入れ替えは操作 swap として記録に残る）
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { normalizeSize, SIZES } from '../../public/js/rules.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ size: '15', swap: 'off' }),
        validate: (patch, current) => ({
            size: SIZES.includes(Number(patch?.size)) ? String(Number(patch.size)) : current?.size ?? '15',
            swap: ['off', 'on'].includes(patch?.swap) ? patch.swap : current?.swap ?? 'off'
        })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 先手の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, settings, firstSeat }) => new Game(
        level.players(players, settings),
        { firstSeat: firstSeat ?? 0, size: normalizeSize(settings?.size), ...(settings?.swap === 'on' ? { swap: true } : {}) }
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

    // 利用者ごとの記録に使う結果：勝った席か、引き分け（winner が席でなければ引き分け）
    result: (game) => {
        if (!game.isOver()) return null;
        return Number.isInteger(game.winner) ? { winners: [game.winner] } : { draw: true };
    },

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
