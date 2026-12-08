/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 協力ゲームなので、盤面は全員に見せる。ビューから隠すのは、正体の分からない印の中身と残りの印の並び、シードだけ（game-view.js）
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn } from '../../public/js/cpu-player.js';
import { LEVELS } from '../../public/js/board.js';

// ロビーの設定：遊び方（家族向け・上級）と、上級の難しさ（新人・ベテラン・ヒーロー）
const MODES = ['family', 'experienced'];
// 超高難度「炎が拡大」（off・on）
const BLAZE = ['off', 'on'];

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    settings: {
        defaults: () => ({ mode: 'family', level: 'recruit', blaze: 'off' }),
        validate: (patch, current) => ({
            mode: MODES.includes(patch?.mode) ? patch.mode : current.mode,
            level: Object.hasOwn(LEVELS, patch?.level) ? patch.level : current.level,
            blaze: BLAZE.includes(patch?.blaze) ? patch.blaze : (current.blaze ?? 'off')
        })
    },

    create: ({ players, settings = {}, random }) => new Game(players, {
        seed: Math.floor(random() * 2 ** 32),
        mode: MODES.includes(settings.mode) ? settings.mode : 'family',
        level: Object.hasOwn(LEVELS, settings.level) ? settings.level : 'recruit',
        blaze: settings.blaze === 'on'
    }),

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
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 利用者ごとの記録：協力ゲームなので、全員が同じ結果（クリアなら勝ち、失敗なら負け）
    result: (game) => (game.result ? { coop: true, won: Boolean(game.result.won) } : null),

    // 対戦中に部屋を出た人の席は、CPU が代わりに続ける。切断は戻ってくるかもしれないので待つ
    // isCPU は persist の players に入るので、部屋を保存して読み直しても CPU のまま。ルールは isCPU を見ない
    onPlayerGone(ctx, { seat, reason }) {
        if (reason !== 'left' || ctx.game.isOver()) return ctx.ignore();
        ctx.game.players[seat].isCPU = true;
    }
};
