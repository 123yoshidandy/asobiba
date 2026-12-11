/**
 * 盤と、駒の動き・取り・勝ちの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 9×9。マスの番号は r*9+c（r は上から、c は左から）。駒：0 空き／1 先手の駒（盤の下側）／2 後手の駒（盤の上側）。陣営（side）は駒と同じ 1・2
 * 先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）。先手が先に動かす
 *
 * 動き：どの駒も、縦か横に、空いているマスをいくらでも進める（飛車のように。飛び越えない）。成りはない
 * 取り：動かした駒と、同じ陣営の別の駒で、相手の駒を縦か横の一直線に挟むと取れる。続けて並んだ相手の駒は、まとめて何枚でも取れる
 *       自分から挟まれる場所へ入っても取られない（取るのは動かした側だけ）。縦と横で同時に挟めば、全部取れる
 * 角の駒：盤の四隅の駒は、一直線に挟めない。隣の2マス（縦と横）を、相手が両方とも自分の駒にすると取れる（そこへ動かした手で決まる）
 * 勝ち：rule が 'five'（五枚取り）なら、通算5枚取った側の勝ち。'all'（全取り）なら、相手の駒をすべて取った側の勝ち
 *       どちらも、次に動かせる駒がない側は負け
 * 引き分け：同じ局面（手番も同じ）が3回出たとき。MAX_PLY 手に達したときは、取った数が多い側の勝ち（同数は引き分け）
 */

export const N = 9;
export const CELLS = N * N;
export const RULES = ['five', 'all'];
export const DEFAULT_RULE = 'five';
export const GOAL = 5;           // 五枚取りの目標
export const MAX_PLY = 300;
export const RULE_NAME = { five: '五枚取り', all: '全取り' };

export const EMPTY = 0;
export const FIRST = 1;          // 先手の駒・陣営
export const SECOND = 2;         // 後手の駒・陣営
export const SIDE_NAME = { 1: '先手', 2: '後手' };

export const normalizeRule = (rule) => (RULES.includes(rule) ? rule : DEFAULT_RULE);
export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq) => Math.floor(sq / N);
export const colOf = (sq) => sq % N;
export const cellOf = (row, col) => row * N + col;
export const CORNERS = [0, N - 1, N * (N - 1), N * N - 1];
export const isCorner = (sq) => CORNERS.includes(sq);
// 各角の隣の2マス
export const CORNER_NEIGHBORS = { 0: [1, N], [N - 1]: [N - 2, 2 * N - 1], [N * (N - 1)]: [N * (N - 2), N * (N - 1) + 1], [N * N - 1]: [N * N - 2, N * (N - 1) - 1] };

// 4方向（上・下・左・右）
export const DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];

// 始めの並び（後手が一番上の段、先手が一番下の段に9枚ずつ）
export function startBoard() {
    const b = Array(CELLS).fill(EMPTY);
    for (let c = 0; c < N; c++) {
        b[cellOf(0, c)] = SECOND;
        b[cellOf(N - 1, c)] = FIRST;
    }
    return b;
}

// 「筋・段」の呼び名（筋は右から 1〜9、段は上から 一〜九。将棋の言い方）
const KANJI = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const coordName = (sq) => `${N - colOf(sq)}${KANJI[rowOf(sq)]}`;

// 駒 from の動き先
export function destinationsFrom(board, from) {
    const list = [];
    if (!board[from]) return list;
    const r0 = rowOf(from);
    const c0 = colOf(from);
    for (const [dr, dc] of DIRS) {
        let r = r0 + dr;
        let c = c0 + dc;
        while (r >= 0 && r < N && c >= 0 && c < N) {
            const to = cellOf(r, c);
            if (board[to] !== EMPTY) break;
            list.push(to);
            r += dr;
            c += dc;
        }
    }
    return list;
}

// 駒を from から to へ動かしたときに取れる相手の駒（マスの並び）。盤は変えない
export function capturesOf(board, from, to) {
    const side = board[from];
    const enemy = otherSide(side);
    const get = (sq) => (sq === from ? EMPTY : board[sq]);
    const out = [];
    const r0 = rowOf(to);
    const c0 = colOf(to);
    // 一直線の挟み：隣から続く相手の駒の先に、自分の駒があれば、その並びを取る
    for (const [dr, dc] of DIRS) {
        const run = [];
        let r = r0 + dr;
        let c = c0 + dc;
        while (r >= 0 && r < N && c >= 0 && c < N && get(cellOf(r, c)) === enemy) {
            run.push(cellOf(r, c));
            r += dr;
            c += dc;
        }
        if (run.length && r >= 0 && r < N && c >= 0 && c < N && get(cellOf(r, c)) === side) out.push(...run);
    }
    // 角の駒：隣の2マスが、両方とも自分の駒になったとき（動かした先がその1つ）
    for (const corner of CORNERS) {
        if (get(corner) !== enemy) continue;
        const [a, b] = CORNER_NEIGHBORS[corner];
        if ((to === a && get(b) === side) || (to === b && get(a) === side)) out.push(corner);
    }
    return out;
}

// side の動けるすべての手 [{ from, to, capture（取れる駒の数） }]
export function legalMoves(board, side) {
    const list = [];
    for (let from = 0; from < board.length; from++) {
        if (board[from] !== side) continue;
        for (const to of destinationsFrom(board, from)) {
            list.push({ from, to, capture: capturesOf(board, from, to).length });
        }
    }
    return list;
}

export function movesFrom(board, side, from) {
    if (board[from] !== side) return [];
    return destinationsFrom(board, from).map(to => ({ from, to, capture: capturesOf(board, from, to).length }));
}

// 盤上の駒の数 { 1: 先手, 2: 後手 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[v]++; });
    return counts;
}

// 動かした後の盤（新しい配列）と、取れた駒
export function boardAfter(board, from, to) {
    const taken = capturesOf(board, from, to);
    const next = [...board];
    next[to] = next[from];
    next[from] = EMPTY;
    taken.forEach(sq => { next[sq] = EMPTY; });
    return { board: next, taken };
}

// 局面の印（盤と手番から作る32ビットの整数。同じ局面かの判定に使う）
const ZOBRIST = (() => {
    const table = [];
    let s = 0x2545F491;
    for (let i = 0; i < CELLS * 3 + 2; i++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        table.push(s ^ Math.imul(s >>> 15, 0x2c1b3c6d));
    }
    return table;
})();

export function positionHash(board, side) {
    let h = ZOBRIST[CELLS * 3 + (side === FIRST ? 0 : 1)];
    for (let i = 0; i < board.length; i++) {
        const v = board[i];
        if (v) h ^= ZOBRIST[i * 3 + v];
    }
    return h >>> 0;
}
