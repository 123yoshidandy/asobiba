/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・オプション・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * ヘックスに乱数はない。隠すのは目隠しの相手の石だけ（game-view.js が席ごとのビューから抜く）。赤が先手で、赤の席は create に渡される firstSeat（毎回ランダム）で決まる。待った（1手戻す）は、ローカルの対戦だけにする
 *
 * ロビーの設定 swap：'off'（スワップなし。既定）・'on'（先手の1手目のあと、後手が色の入れ替えを選べる）
 * ロビーの設定 blind：'off'（既定）・'on'（目隠し。相手の石が見えない。スワップは使わない）
 * ロビーの設定 rex：'off'（既定）・'on'（逆ヘックス。先につないだ方が負け）
 * ロビーの設定 size（'7'・'9'・'11'・'13'。既定は '11'）・shape（'rhombus'・'triangle'。既定はひし形）。ないときは 11 のひし形
 */

import Game, { PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';
import { SIZE, SIZES, SHAPES } from '../../public/js/rules.js';
import { withClockDefinition, FISCHER_PRESETS } from '../../public/js/clock-kit.js';

const SWAP_VALUES = ['off', 'on'];

// ロビーの設定（CPU の強さは levelSettings が足す）
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ swap: 'off', blind: 'off', size: String(SIZE), shape: 'rhombus', rex: 'off' }),
        validate: (patch, current) => ({
            swap: SWAP_VALUES.includes(patch?.swap) ? patch.swap : current?.swap ?? 'off',
            blind: SWAP_VALUES.includes(patch?.blind) ? patch.blind : current?.blind ?? 'off',
            size: SIZES.map(String).includes(String(patch?.size)) ? String(patch.size) : current?.size ?? String(SIZE),
            shape: SHAPES.includes(patch?.shape) ? patch.shape : current?.shape ?? 'rhombus',
            rex: SWAP_VALUES.includes(patch?.rex) ? patch.rex : current?.rex ?? 'off'
        })
    }
});

const definition = {
    minPlayers: PLAYERS,
    maxPlayers: PLAYERS,
    allowCpu: true,

    settings: level,

    // 部屋の CPU の強さは、ロビーで選ぶ。乱数は使わない
    // 先手（赤）の席は beginMatch が決めた firstSeat（毎回ランダム）。席順は変えない
    create: ({ players, settings, firstSeat }) => new Game(
        level.players(players, settings),
        {
            firstSeat: firstSeat ?? 0, swap: settings?.swap === 'on', ...(settings?.blind === 'on' ? { blind: true } : {}),
            ...(SIZES.includes(Number(settings?.size)) && Number(settings.size) !== SIZE ? { size: Number(settings.size) } : {}),
            ...(settings?.shape === 'triangle' ? { shape: 'triangle' } : {}),
            ...(settings?.rex === 'on' ? { rex: true } : {})
        }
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
