/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 伏せた情報を隠すのはビュー（createGameView）の役目。各プレイヤーには、そのプレイヤーから見える状態だけを送る
 * - 袋は色ごとの数だけ（次に引く色と目はシードから決まるので、シードも送らない）。CPU の値も送らない
 * - 個人の目標と、配られた窓枠は本人にだけ。選んだ窓は、全員が選び終えるまで本人にだけ（終わったら個人の目標も全員に）
 * - 観戦者には、だれの個人の目標も入れない
 * 窓を選ぶ間は全員が同時に操作する。ラウンドの間に操作を待っている人は game.actors()（手番の人か、道具で置く場所・目を選ぶ人）
 * 部屋の人数は2〜4人（1人用は、部屋を作らずにローカルで遊ぶ）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel, ONLINE_SEARCH } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const level = levelSettings(normalizeLevel);

export default {
    minPlayers: Math.max(2, MIN_PLAYERS),
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで CPU の強さを選ぶ
    settings: level,

    // シードは、共通部品の乱数から作る（テストでは乱数を固定できる）
    // 部屋の CPU の強さは、ロビーで選ぶ
    create: ({ players, settings, random }) => new Game(
        level.players(players, settings),
        { seed: Math.floor(random() * 2 ** 32) }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 60),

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
        step: (game) => runCpuStep(game, undefined, undefined, ONLINE_SEARCH),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
