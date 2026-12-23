/**
 * オンライン対戦に差し込むゲームの定義（netplay-kit の「ゲームの定義」の形）
 * server/src/handler.js（AWS）と、web-games の npm run dev:online（手元のテスト用サーバー）が、この定義を使う
 *
 * 部屋には参加者・シード・操作の記録だけを保存し、操作を受けるたびに記録からゲームを再現する
 * 手札と山の並びを隠すのはビュー（createGameView）の役目。手札の中身と並びは本人にだけ入れ、ほかの人には枚数だけ
 * 操作を待っている人は game.actors()。取引の段階では、手番の人と、まだ「取引しない」と言っていない人が同時に待つ
 * 売る（harvest）と3つ目の畑を買う（buyField）は、待っている人でなくてもいつでも送れる
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS, COMMAND_FIELDS } from '../../public/js/game.js';
import { createGameView } from '../../public/js/game-view.js';
import { runCpuStep, isCpuTurn, normalizeLevel } from '../../public/js/cpu-player.js';
import { levelSettings } from 'netplay-kit/server/level-settings.js';

const int = (v) => (Number.isInteger(v) ? v : -1);
const ints = (v, max = 30) => (Array.isArray(v) ? v.slice(0, max).map(int) : []);
const types = (v) => (v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).slice(0, 12).map(([k, n]) => [String(k).slice(0, 12), int(n)]))
    : {});

// 端末から届いた操作は、種類ごとに決まった項目だけを取り出す（中身の検証は Game.applyCommand が行う）
export function sanitize(command) {
    if (!command || typeof command !== 'object' || !Object.hasOwn(COMMAND_FIELDS, command.type)) return null;
    const { type } = command;
    switch (type) {
        case 'plant': return { type, field: int(command.field) };
        case 'offer': return {
            type,
            to: int(command.to),
            give: { faceUp: ints(command.give?.faceUp, 2), hand: ints(command.give?.hand) },
            want: { faceUp: ints(command.want?.faceUp, 2), types: types(command.want?.types) },
            // 選んだときの表の並び（古い提案を断るため）
            ...(Array.isArray(command.face) ? { face: command.face.slice(0, 3).map(t => String(t).slice(0, 12)) } : {})
        };
        case 'respond': return { type, accept: command.accept === true, hand: ints(command.hand) };
        case 'plantPending': return { type, index: int(command.index), field: int(command.field) };
        case 'harvest': return { type, field: int(command.field) };
        default: return { type };
    }
}

const level = levelSettings(normalizeLevel);

export default {
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    allowCpu: true,

    // ロビーで CPU の強さを選ぶ
    settings: level,

    // シードは、共通部品の乱数から作る（テストでは乱数を固定できる）。部屋の CPU の強さは、ロビーで選ぶ
    create: ({ players, settings, random }) => new Game(
        level.players(players, settings),
        { seed: Math.floor(random() * 2 ** 32) }
    ),

    persist: (game) => game.persist(),
    restore: (saved) => Game.replay(saved.players, saved.options, saved.commands),

    view: (game, seat, { since } = {}) => createGameView(game, seat, { since: since ?? 0 }),
    spectatorView: (game, { since } = {}) => createGameView(game, null, { since: since ?? 0 }),
    mark: (game) => game.logTotal,
    joinMark: (game) => Math.max(0, game.logTotal - 50),

    actions: {
        command({ game, seat, message, reject }) {
            // 断るときは、状態を変える前に reject する（applyCommand は断るとき状態を変えない）
            const command = sanitize(message?.command);
            if (!command) return reject('今はその操作はできません');
            if (!game.applyCommand(seat, command)) return reject(game.lastError ?? '今はその操作はできません');
        }
    },

    isOver: (game) => game.isOver(),

    cpu: {
        needsStep: (game) => isCpuTurn(game),
        step: (game) => runCpuStep(game),
        progress: (game) => game.commands.length
    },

    // 対戦中に部屋を出た人の席は、CPU（ロビーで選んだ強さ）が代わりに続ける。切断は戻ってくるかもしれないので待つ
    onPlayerGone: level.takeover()
};
