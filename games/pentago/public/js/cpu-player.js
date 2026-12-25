/**
 * CPU の判断（DOM に依存しない）
 * CPU は自分の席のビュー（盤・手番。隠す情報はない）だけを見て決める。乱数はゲームのものを使わず、ビューから作る
 *
 * 強さ（読みは engine.js。5つ並びの窓の点で評価し、深さと候補の数で打ち切る。時間は使わない）
 * - やさしい：ほとんど、空きマスと回し方の無作為（読まない）。1割強だけ、1手読みで点の大きな迷いを足して指す
 * - ふつう：1手読み。置いて回したあとの盤を評価して一番よい手を選ぶ（自分の勝ちは逃さず、相手の並びの芽は摘む）。小さな迷いを足す。相手の返しは読まない。ときどき読まずに、すぐには負けない手から選ぶ
 * - つよい：4手読み（自分・相手・自分・相手）。上位の候補だけを深く読み、相手の5つ並びを回して崩す手や、2段構えの狙いも見る。1手 0.3 秒ほど
 */

import { createRandom } from './random.js';
import { createGameView } from './game-view.js';
import { analyze, analyzeXl, xlThreats, WIN, encodeMove } from './engine.js';
import { colorOf, colorBit, legalMoves, rotated, fiveMask, DIRS } from './rules.js';
import { CPU_LEVELS, createNormalizeLevel } from './cpu-levels.js';

export { CPU_LEVELS };
export const LEVELS = {
    easy: { depth: 1, noise: 40, sensible: 0.12 },
    // slip：読まずに、すぐには負けない手から無作為に選ぶ割合
    normal: { depth: 1, noise: 6, slip: 0.4 },
    strong: { depth: 4, rootLimit: 50, breadth: { 3: 16, 2: 11 }, noise: 0 }
};
// 4人の盤（engine.js の analyzeXl）。guard は、相手の次の勝ちまで調べる手の数
export const XL_LEVELS = {
    easy: { guard: 0, noise: 40, sensible: 0.12 },
    normal: { guard: 0, noise: 6, slip: 0.3 },
    strong: { guard: 120, noise: 0 }
};
// 旧い強さの id を今の3段階に読み替える。知らない id は ふつう
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong', master: 'strong' } });

const cpuRandom = (view) => {
    let seed = Math.imul(view.ply + 1, 0x9E3779B1) ^ Math.imul(view.current + 1, 0x85EBCA6B);
    view.board.forEach((s, i) => { if (s) seed = Math.imul(seed ^ (s * 67 + i), 0x165667B1); });
    return createRandom(seed >>> 0);
};

export const isCpuTurn = (game) => !game.isOver() && game.players[game.current]?.isCPU;

const viewColor = (view) => colorOf(view.current, view.firstSeat ?? 0, view.players?.length ?? 2);

export function think(view, level = 'normal') {
    const id = normalizeLevel(level);
    return view.xl ? analyzeXl(view.board, viewColor(view), XL_LEVELS[id]) : analyze(view.board, viewColor(view), LEVELS[id]);
}

// sq に color を置いて quad を dir に回したあとの盤
const played = (board, color, { sq, quad, dir }) => {
    const next = [...board];
    next[sq] = color;
    return rotated(next, quad, dir);
};

const quadsOf = (board) => (board.length === 81 ? 9 : 4);
const allMoves = (squares, quads) => squares.flatMap(sq => Array.from({ length: quads }, (_, quad) => DIRS.map(dir => ({ sq, quad, dir }))).flat());

// color が1手で勝てるか（自分の色だけが5つ並ぶ）
const canWin = (board, color) => board.length === 81
    ? Boolean(xlThreats(Int8Array.from(board)) & colorBit(color))
    : allMoves(legalMoves(board), quadsOf(board)).some(move => fiveMask(played(board, color, move)) === colorBit(color));

// 見落とし：読まずに打つ手（読んで打つときは null）。1手で勝てるときは読み、打った直後に負ける手と、相手が次に勝てる手は選ばない
function slipMove(view, squares, random) {
    const color = viewColor(view);
    if (canWin(view.board, color)) return null;
    const count = view.players?.length ?? 2;
    const next = color % count + 1;   // 次に打つ色
    const pool = allMoves(squares, quadsOf(view.board));
    while (pool.length) {
        const [move] = pool.splice(Math.floor(random() * pool.length), 1);
        const board = played(view.board, color, move);
        const mask = fiveMask(board);
        if (mask && !(mask & colorBit(color))) continue;
        if (mask || !canWin(board, next)) return move;
    }
    return null;
}

// 打つ手 { sq, quad, dir }（なければ null）
export function chooseMove(view, level = 'normal') {
    level = normalizeLevel(level);
    const opt = (view.xl ? XL_LEVELS : LEVELS)[level];
    const random = cpuRandom(view);
    const moves = view.moves ?? legalMoves(view.board);
    if (!moves.length) return null;
    if (level === 'easy' && random() >= opt.sensible) {
        // 読まずに、空きマスと回し方を無作為に選ぶ
        return { sq: moves[Math.floor(random() * moves.length)], quad: Math.floor(random() * quadsOf(view.board)), dir: DIRS[Math.floor(random() * 2)] };
    }
    if (opt.slip && random() < opt.slip) {
        const move = slipMove(view, moves, random);
        if (move) return move;
    }
    const { scored } = think(view, level);
    if (!scored.length) return { sq: moves[0], quad: 0, dir: 'cw' };
    let best = null;
    let bestScore = -Infinity;
    scored.forEach(({ sq, quad, dir, score, code }) => {
        const decided = Math.abs(score) > WIN / 2;
        const value = score + (decided ? 0 : random() * (opt.noise ?? 0)) - (decided ? 0 : code * 1e-9);
        if (value > bestScore) {
            bestScore = value;
            best = { sq, quad, dir };
        }
    });
    return best;
}

export function decide(view, level = 'normal') {
    const move = chooseMove(view, level);
    return move === null ? null : { type: 'move', ...move };
}

// 人の席のおすすめの手（ヒント）。CPU（つよい）と同じ読みを、その席のビューで出す。画面に出すだけで、記録には入れない
export function suggest(game, seat) {
    if (game.isOver() || game.current !== seat) return null;
    return decide(createGameView(game, seat), 'strong');
}

// CPU の番なら1手打つ。打てたら true
export function runCpuStep(game) {
    if (!isCpuTurn(game)) return false;
    const seat = game.current;
    const view = createGameView(game, seat);
    const command = decide(view, game.players[seat].cpuLevel ?? 'normal');
    if (command && game.applyCommand(seat, command)) return true;
    const fallback = view.moves[0];
    return fallback !== undefined && game.applyCommand(seat, { type: 'move', sq: fallback, quad: 0, dir: 'cw' });
}

export { encodeMove };
