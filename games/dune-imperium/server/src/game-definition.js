/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 隠すのはビュー（createGameView）の役目。各プレイヤーには、そのプレイヤーから見える状態だけを送る
 * - 山札は枚数だけ。手札と陰謀カードは本人にだけ
 * - 操作を待っている人は、いつも0人か1人（game.actors()）。紛争の褒美の選択などで、手番でない人が答えることもある
 * - リーダーはシードで配る
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS, intrigueBlocked } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const int = (value) => (Number.isInteger(value) ? value : -1);
const str = (value, max = 24) => String(value ?? '').slice(0, max);

// 端末から届いた操作は、種類ごとに決まった項目だけを取り出す（中身の検証は Game.applyCommand が行う）
export function sanitize(command) {
    if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return null;
    const { type } = command;
    switch (type) {
        case 'agent': return { type, card: int(command.card), space: str(command.space) };
        case 'buy': return { type, slot: Number.isInteger(command.slot) ? command.slot : str(command.slot) };
        case 'plot':
        case 'combat':
        case 'choose': return { type, index: int(command.index) };
        case 'reveal':
        case 'done':
        case 'pass': return { type };
        default: return null;
    }
}

// ロビーの設定：長さ（ふつう・短い）と CPU の強さ
const level = levelSettings(normalizeLevel, {
    base: {
        defaults: () => ({ length: 'normal' }),
        validate: (patch, current) => ({ length: ['normal', 'short'].includes(patch?.length) ? patch.length : current?.length ?? 'normal' })
    }
});

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで長さと CPU の強さを選ぶ
    settings: level,

    // シードは、共通部品の乱数から作る（テストでは乱数を固定できる）
    // 部屋の CPU の強さは、ロビーで選ぶ
    create: ({ players, settings, random }) => new Game(
        level.players(players, settings),
        { seed: Math.floor(random() * 2 ** 32), short: settings?.length === 'short' }
    ),

    // 保存するのは記録だけ。読み込むたびに記録から再現する
    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logs.length,
    joinMark: (game) => Math.max(0, game.logs.length - 60),

    actions: {
        command({ game, seat, message, reject }) {
            // 断るときは、状態を変える前に reject する（applyCommand は断るとき状態を変えない）
            const command = sanitize(message?.command);
            if (!command) return reject('今はその操作はできません');
            // 払えなくて何も起きないカードは使わせない（記録の再現には関わらないように、ここで断る）
            if (command.type === 'plot' || command.type === 'combat') {
                const p = game.players[seat];
                const blocked = p && intrigueBlocked(p, p.intrigue[command.index]);
                if (blocked) return reject(blocked);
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

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける（ルールは CPU かどうかに関係しないので、記録の再現はずれない）
    // 切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
