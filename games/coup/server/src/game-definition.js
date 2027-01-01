/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 手札を隠すのはビュー（createGameView）の役目。各プレイヤーには、そのプレイヤーから見える状態だけを送る
 * - ほかの人の手札・山の並び・交換で引いた札・チャレンジのあとに引き直した札は、本人にしか入れない
 * - 観戦者には、だれの手札も入れない（失った札は全員に見せる）
 * - チャレンジとブロックの答えを待つ人は、ルールだけで決まる（手札で変わらない）ので、だれに聞いているかから手札は分からない
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel, ONLINE_SEARCH } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// ロビーの設定 reform（'off'・'on'。改革派の拡張。設定がない古い部屋は off）
const reformOf = (settings) => (settings?.reform === 'on' ? 'on' : 'off');
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ reform: 'off' }),
        validate: (patch, current) => ({ ...current, reform: reformOf(patch && Object.hasOwn(patch, 'reform') ? patch : current) })
    }
});

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで CPU の強さと、改革派の拡張を選ぶ
    settings: level,

    // シードと最初の番の人は、共通部品の乱数から作る（テストでは乱数を固定できる）
    // 部屋の CPU の強さは、ロビーで選ぶ
    create: ({ players, settings, random }) => new Game(
        level.players(players, settings),
        { seed: Math.floor(random() * 2 ** 32), ...(reformOf(settings) === 'on' ? { reformation: true } : {}) }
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
            // チャレンジ・通す・ブロックは、画面に出ていた場面（seen = 手番の番号:場面）を添えて届く。先に進んでいたら、次の場面に当てずに断る
            // 添えない古い画面は、そのまま受ける
            if (['allow', 'challenge', 'block'].includes(command.type) && command.seen !== undefined && command.seen !== `${game.turnNumber}:${game.phase}`) {
                return reject('宣言が先に進みました');
            }
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        // 生きている人がいなければ、見る人を待たせないように読まずに打つ
        step: (game) => runCpuStep(game, undefined, undefined, game.players.some(p => !p.isCPU && p.hand.length) ? ONLINE_SEARCH : null),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
