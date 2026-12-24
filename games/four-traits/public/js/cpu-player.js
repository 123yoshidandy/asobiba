/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。調べる局面の数で打ち切り、時間は使わない）
 * - やさしい：置き場所も渡す駒も、ほとんど無作為。そろう場所は、半分ほど見つける
 * - ふつう：そろう場所には必ず置き、相手がすぐそろえられる駒は渡さない（1手先まで）
 * - つよい：先の手まで読み、終盤は読み切る
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { winningCells, groupsOf } from './rules.js';
import { iterate, dangerMask } from './engine.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: {},
    normal: {},
    strong: { nodes: 60000 }
};
export const normalizeLevel = createNormalizeLevel();

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((p, i) => { if (p >= 0) seed = Math.imul(seed ^ (p * 31 + i + 1), 0x165667B1); });
    if (view.hand !== null) seed = Math.imul(seed ^ (view.hand + 7), 0x27D4EB2F);
    return createRandom(seed >>> 0);
};
const pick = (list, random) => list[Math.floor(random() * list.length)];

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const maskOf = (pieces) => pieces.reduce((m, p) => m | (1 << p), 0);

// 相手がすぐそろえられない駒（なければ全部）
function safePieces(view, board = view.board) {
    const left = view.left;
    const danger = dangerMask(board, groupsOf(view.square));
    const safe = left.filter(p => !((danger >> p) & 1));
    return safe.length ? safe : left;
}

// 置いたあとに、安全な駒を渡せる場所（なければ全部）
function safePlaces(view) {
    const board = [...view.board];
    const left = maskOf(view.left);
    const groups = groupsOf(view.square);
    const list = view.legal.places.filter(cell => {
        board[cell] = view.hand;
        const ok = (left & ~dangerMask(board, groups)) !== 0;
        board[cell] = -1;
        return ok;
    });
    return list.length ? list : view.legal.places;
}

// 読みの値がいちばん大きい手（同じ値なら、乱数で選ぶ）
function bestOf(scored, random) {
    const max = Math.max(...scored.map(s => s.value));
    return pick(scored.filter(s => s.value === max), random).move;
}

function strongCommand(view, random) {
    const board = [...view.board];
    const left = maskOf(view.left);
    const empties = board.filter(p => p < 0).length;
    if (view.step === 'place') {
        const win = winningCells(board, view.hand, view.square);
        if (win.length) return { type: 'place', to: win[0] };
        const scored = iterate(view.square, LEVELS.strong.nodes, view.legal.places, empties, (search, cell, depth) => search.placeValue(board, left, view.hand, cell, depth));
        return { type: 'place', to: bestOf(scored, random) };
    }
    // すぐそろう駒は読まなくても負けなので除く
    const scored = iterate(view.square, LEVELS.strong.nodes, safePieces(view), empties, (search, piece, depth) => search.giveValue(board, left, piece, depth - 1));
    return { type: 'give', piece: bestOf(scored, random) };
}

export function decide(view, level = 'normal') {
    level = normalizeLevel(level);
    if (!view.step) return null;
    const random = cpuRandom(view);
    if (level === 'strong') return strongCommand(view, random);
    if (view.step === 'place') {
        const win = winningCells([...view.board], view.hand, view.square);
        if (win.length && (level === 'normal' || random() < 0.5)) return { type: 'place', to: win[0] };
        return { type: 'place', to: pick(level === 'normal' ? safePlaces(view) : view.legal.places, random) };
    }
    return { type: 'give', piece: pick(level === 'normal' ? safePieces(view) : view.legal.pieces, random) };
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読み。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// 読みが答えを返さなかったときの、合法手の先頭
function fallbackCommand(view) {
    if (view.step === 'place') return { type: 'place', to: view.legal.places[0] };
    return { type: 'give', piece: view.legal.pieces[0] };
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    return game.applyCommand(seat, fallbackCommand(view));
}

