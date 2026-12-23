/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 手札と伏せたカードを隠すのはビュー（createGameView）の役目。各プレイヤーには、そのプレイヤーから見える状態だけを送る
 * - ほかの人の手札は枚数だけ。2人のときに除いた10枚は、だれにも入れない
 * - 渡している途中のカードの中身は、見た人（親と、見てから回した人）にだけ入れる。観戦者には入れない
 * - 表になったカード（前に置いたカード、終わった回）は全員に見せる
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

// 席 seat から見てよい状態だけにする（seat が null の観戦者には、だれの手札も伏せたカードの中身も入れない）
const sanitize = (game, seat, since) => createGameView(game, seat, { since: since ?? 0 });

const level = levelSettings(normalizeLevel);

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで CPU の強さを選ぶ
    settings: level,

    // シードと最初の親は、共通部品の乱数から作る（テストでは乱数を固定できる）
    // 部屋の CPU の強さは、ロビーで選ぶ
    create: ({ players, settings, random }) => new Game(
        level.players(players, settings),
        { seed: Math.floor(random() * 2 ** 32) }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => sanitize(game, seat, since),
    spectatorView: (game, { since } = {}) => sanitize(game, null, since),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 50),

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

    // 勝ち負けの記録：負けるのは「同じ虫を4枚そろえた人」だけ。ほかの人は全員勝ち（順位は負けた人が下、ほかは同じ）
    result: (game) => (game.loser === null ? null : { ranks: game.players.map((_, seat) => (seat === game.loser ? 2 : 1)) }),

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
