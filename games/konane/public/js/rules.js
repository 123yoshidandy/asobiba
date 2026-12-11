/**
 * 盤と、石の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * コナネ（ハワイの古い盤ゲーム）。盤は 6×6（選べば 8×8）。マスの番号は r*n+c（r は上から、c は左から）。石：0 空き／1 黒／2 白
 * 陣営（side）は石と同じ 1（黒）・2（白）。黒の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）。黒が先に動かす
 *
 * 始めの並び：黒と白を、市松（互い違い）に敷き詰める。左上の角のマスは黒
 * 最初の2手（石を取り除く）：①黒が、自分の石を1つ取り除く。選べるのは、盤の真ん中の2つ（斜めに並ぶ黒の石）か、黒の角の石（左上・右下）
 *                          ②白が、その空いたマスの隣（縦か横）にある白の石を1つ取り除く
 * 動き：自分の石で、縦か横に、すぐ隣の相手の石を1つ飛び越えて、その向こうの空きマスに止まる。飛び越えた石は取る
 *       同じ向きなら、続けて何個でも飛び越えられる（途中で止まってもよい＝連続して飛ぶかは任意。向きは変えられない）
 *       取らない動きはない。飛べる石が1つもない側は、動けずに負ける（引き分けはない）
 */

export const SIZES = [6, 8];
export const DEFAULT_SIZE = 6;
export const SIZE_NAME = { 6: '6×6', 8: '8×8' };

export const EMPTY = 0;
export const FIRST = 1;          // 黒の石・陣営（先に動かす）
export const SECOND = 2;         // 白の石・陣営
export const SIDE_NAME = { 1: '黒', 2: '白' };

export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : DEFAULT_SIZE);
export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq, n) => Math.floor(sq / n);
export const colOf = (sq, n) => sq % n;
export const cellOf = (row, col, n) => row * n + col;

// 4方向（上・下・左・右）
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// 「列（左から A）・段（下から 1）」の呼び名
export const coordName = (sq, n) => `${'ABCDEFGH'[colOf(sq, n)]}${n - rowOf(sq, n)}`;

// 始めの並び（市松。r+c が偶数なら黒）
export function startBoard(n = DEFAULT_SIZE) {
    const board = Array(n * n).fill(EMPTY);
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) board[cellOf(r, c, n)] = (r + c) % 2 === 0 ? FIRST : SECOND;
    }
    return board;
}

// 黒が最初に取り除ける石：盤の真ん中の斜めの2つと、黒の角の2つ
export function openingRemovals(n = DEFAULT_SIZE) {
    const h = n / 2;
    return [cellOf(h - 1, h - 1, n), cellOf(h, h, n), 0, n * n - 1];
}

// 白が取り除ける石：空いたマス gap の隣にある白の石
export function replyRemovals(board, gap, n = DEFAULT_SIZE) {
    const list = [];
    const r0 = rowOf(gap, n);
    const c0 = colOf(gap, n);
    for (const [dr, dc] of DIRS) {
        const r = r0 + dr;
        const c = c0 + dc;
        if (r < 0 || r >= n || c < 0 || c >= n) continue;
        const sq = cellOf(r, c, n);
        if (board[sq] === SECOND) list.push(sq);
    }
    return list;
}

// 石 from の動き [{ from, to, capture（飛び越える石の数）, over（飛び越える石のマスの並び） }]
export function movesFrom(board, from, n = DEFAULT_SIZE) {
    const side = board[from];
    const list = [];
    if (!side) return list;
    const enemy = otherSide(side);
    const r0 = rowOf(from, n);
    const c0 = colOf(from, n);
    for (const [dr, dc] of DIRS) {
        const over = [];
        for (let k = 1; ; k++) {
            const mr = r0 + dr * (2 * k - 1);
            const mc = c0 + dc * (2 * k - 1);
            const lr = r0 + dr * 2 * k;
            const lc = c0 + dc * 2 * k;
            if (lr < 0 || lr >= n || lc < 0 || lc >= n) break;
            if (board[cellOf(mr, mc, n)] !== enemy || board[cellOf(lr, lc, n)] !== EMPTY) break;
            over.push(cellOf(mr, mc, n));
            list.push({ from, to: cellOf(lr, lc, n), capture: k, over: [...over] });
        }
    }
    return list;
}

// side の動けるすべての手
export function legalMoves(board, side, n = DEFAULT_SIZE) {
    const list = [];
    for (let from = 0; from < board.length; from++) {
        if (board[from] === side) list.push(...movesFrom(board, from, n));
    }
    return list;
}

// from から to へ動く手（なければ null）
export function findMove(board, from, to, n = DEFAULT_SIZE) {
    return movesFrom(board, from, n).find(m => m.to === to) ?? null;
}

// 盤上の石の数 { 1: 黒, 2: 白 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[v]++; });
    return counts;
}

// 動かした後の盤（新しい配列）と、取れた石
export function boardAfter(board, move) {
    const next = [...board];
    next[move.to] = next[move.from];
    next[move.from] = EMPTY;
    move.over.forEach(sq => { next[sq] = EMPTY; });
    return { board: next, taken: [...move.over] };
}
