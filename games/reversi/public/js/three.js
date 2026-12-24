/**
 * 3人で打つ（options.three）の盤の処理と CPU。DOM に依存しない
 * 石：1 黒・2 白・4 赤（0 は空き、3 は穴）。順番は黒 → 白 → 赤
 * - 自分の石ではさんだ他の色の石（2色がまじってもよい）は、すべて自分の色になる
 * - はさめるマスがないときは、どれかの石のとなり（8方向）の空きマスに置ける（返らない）
 */

import { EMPTY, BLACK, WHITE, HOLE, sizeOf } from './rules.js';

export const RED = 4;
export const THREE_PLAYERS = 3;
export const THREE_COLORS = [BLACK, WHITE, RED];   // 黒の席から順

export const threeColor = (seat, blackSeat = 0) => THREE_COLORS[(seat - blackSeat + THREE_PLAYERS) % THREE_PLAYERS];

const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const isStone = (v) => v === BLACK || v === WHITE || v === RED;

// 最初の盤：真ん中の 3×3 に、3色を3つずつ（どの行・列にも1色ずつ）
export function threeBoard(size) {
    const board = Array(size * size).fill(EMPTY);
    const from = size / 2 - 2;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) board[(from + 1 + r) * size + from + 1 + c] = THREE_COLORS[(r + c) % 3];
    return board;
}

function neighbors(sq, size) {
    const r = Math.floor(sq / size);
    const c = sq % size;
    return DIRS.map(([dr, dc]) => [r + dr, c + dc]).filter(([y, x]) => y >= 0 && y < size && x >= 0 && x < size).map(([y, x]) => y * size + x);
}

export function threeFlips(board, sq, color) {
    if (board[sq] !== EMPTY) return [];
    const size = sizeOf(board);
    const flips = [];
    for (const [dr, dc] of DIRS) {
        const line = [];
        let r = Math.floor(sq / size) + dr;
        let c = (sq % size) + dc;
        while (r >= 0 && r < size && c >= 0 && c < size && isStone(board[r * size + c]) && board[r * size + c] !== color) {
            line.push(r * size + c);
            r += dr;
            c += dc;
        }
        if (line.length && r >= 0 && r < size && c >= 0 && c < size && board[r * size + c] === color) flips.push(...line);
    }
    return flips;
}

export function threeMoves(board, color) {
    const flipping = [];
    for (let sq = 0; sq < board.length; sq++) if (threeFlips(board, sq, color).length) flipping.push(sq);
    if (flipping.length) return flipping;
    const size = sizeOf(board);
    return board.map((v, sq) => sq).filter(sq => board[sq] === EMPTY && neighbors(sq, size).some(n => isStone(board[n])));
}

export function threeApply(board, sq, color) {
    const flips = threeFlips(board, sq, color);
    const next = [...board];
    next[sq] = color;
    flips.forEach(f => { next[f] = color; });
    return { board: next, flips };
}

export function threeCount(board) {
    const of = (color) => board.filter(v => v === color).length;
    return { black: of(BLACK), white: of(WHITE), red: of(RED), empty: of(EMPTY) };
}

// ---- CPU ----

// マスの重み：空いた角の隣は避ける。角と辺は取りたい
function weights(board) {
    const size = sizeOf(board);
    const last = size - 1;
    return board.map((v, sq) => {
        const r = Math.floor(sq / size);
        const c = sq % size;
        const edgeR = r === 0 || r === last;
        const edgeC = c === 0 || c === last;
        if (edgeR && edgeC) return 60;
        const nearR = r <= 1 || r >= last - 1;
        const nearC = c <= 1 || c >= last - 1;
        const corner = (r <= 1 ? 0 : last) * size + (c <= 1 ? 0 : last);
        if (nearR && nearC && board[corner] === EMPTY) return -20;
        return edgeR || edgeC ? 8 : 2;
    });
}

// color から見た点。終わりに近いほど石の数を重くする
function score(board, color, w) {
    const empty = board.filter(v => v === EMPTY).length;
    const stoneWeight = empty < 10 ? 20 : 1;
    const total = {};
    board.forEach((v, sq) => { if (isStone(v)) total[v] = (total[v] ?? 0) + stoneWeight + (empty < 10 ? 0 : w[sq]); });
    const rival = Math.max(...THREE_COLORS.filter(c => c !== color).map(c => total[c] ?? 0));
    return (total[color] ?? 0) - rival;
}

// 相手2人が、それぞれ自分の点がいちばん良くなる手を打ったあとの盤
function replies(board, color, w) {
    let next = board;
    const start = THREE_COLORS.indexOf(color);
    for (let i = 1; i < THREE_PLAYERS; i++) {
        const rival = THREE_COLORS[(start + i) % THREE_PLAYERS];
        let best = null;
        let bestScore = -Infinity;
        for (const sq of threeMoves(next, rival)) {
            const b = threeApply(next, sq, rival).board;
            const s = score(b, rival, w);
            if (s > bestScore) [best, bestScore] = [b, s];
        }
        if (best) next = best;
    }
    return next;
}

// 強さごとの手。やさしい：ほとんど無作為。ふつう：打った直後の点（ときどき無作為）。つよい：相手2人の返し手まで読む
export function chooseThree(view, level, random) {
    const moves = view.moves ?? [];
    if (!moves.length) return null;
    const any = () => moves[Math.floor(random() * moves.length)];
    if (level === 'easy' && random() >= 0.15) return any();
    if (level === 'normal' && random() < 0.3) return any();
    const color = view.colors[view.current];
    const w = weights(view.board);
    let best = null;
    let bestScore = -Infinity;
    for (const sq of moves) {
        const after = threeApply(view.board, sq, color).board;
        const s = score(level === 'strong' ? replies(after, color, w) : after, color, w) + random() * 0.5 + (level === 'strong' ? w[sq] / 4 : 0);
        if (s > bestScore) [best, bestScore] = [sq, s];
    }
    return best;
}
