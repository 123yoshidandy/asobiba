/**
 * 盤と、石の置き方・勝ちの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * コネクト6（Connect6。台湾発の連珠系のゲーム）。盤は 15×15（選べば 19×19）。マスの番号は r*n+c（r は上から、c は左から）
 * 石：0 空き／1 黒／2 白。陣営（side）は石と同じ 1（黒）・2（白）。黒の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダム）
 *
 * 置き方：黒が先手。最初の1回だけ、黒は石を1個置く。そのあとは、白・黒・白…と交互に、石を2個ずつ置く（1回の手番に2個。置いたら動かせない）
 *        2個は、空いている別々のマスに置く（置く順は決まっていない）
 * 勝ち：縦・横・斜めのどれかに、自分の石を6個以上、切れ目なく並べた側が勝ち（7個以上でもよい）。並んだ時点で終わる
 * 引き分け：盤がすべて埋まったとき
 */

export const SIZES = [15, 19];
export const DEFAULT_SIZE = 15;
export const SIZE_NAME = { 15: '15×15', 19: '19×19' };
export const WIN_LEN = 6;

export const EMPTY = 0;
export const FIRST = 1;          // 黒の石・陣営（先に置く）
export const SECOND = 2;         // 白の石・陣営
export const SIDE_NAME = { 1: '黒', 2: '白' };

export const normalizeSize = (size) => (SIZES.includes(Number(size)) ? Number(size) : DEFAULT_SIZE);
export const sideOfSeat = (seat, firstSeat = 0) => (seat === firstSeat ? FIRST : SECOND);
export const otherSide = (side) => 3 - side;

export const rowOf = (sq, n) => Math.floor(sq / n);
export const colOf = (sq, n) => sq % n;
export const cellOf = (row, col, n) => row * n + col;

// 4つの向き（横・縦・右下がり・右上がり）
export const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

// 「列（左から A。I は使わない）・段（下から 1）」の呼び名
const COLS = 'ABCDEFGHJKLMNOPQRST';
export const coordName = (sq, n) => `${COLS[colOf(sq, n)]}${n - rowOf(sq, n)}`;

export const startBoard = (n = DEFAULT_SIZE) => Array(n * n).fill(EMPTY);

// 盤の中央のマス
export const centerOf = (n = DEFAULT_SIZE) => cellOf((n - 1) >> 1, (n - 1) >> 1, n);

// この手番で置く石の数。最初の1回（turnNo 0）は1個、そのあとは2個。空きが足りないときは空きの数
export const stonesToPlace = (turnNo, empties) => Math.min(turnNo === 0 ? 1 : 2, empties);

export const countEmpty = (board) => board.reduce((s, v) => s + (v === EMPTY ? 1 : 0), 0);

/**
 * sq を通って、side の石が6個以上並ぶ線（なければ null）。sq の石は side のものとして数える（盤に置いたあとに呼ぶ）
 * 戻り値は、並んだマスの番号（端から端まで、切れ目のない並び）
 */
export function winLineThrough(board, sq, side, n = DEFAULT_SIZE) {
    const r0 = rowOf(sq, n);
    const c0 = colOf(sq, n);
    for (const [dr, dc] of DIRS) {
        const line = [sq];
        for (const sign of [-1, 1]) {
            for (let k = 1; ; k++) {
                const r = r0 + dr * k * sign;
                const c = c0 + dc * k * sign;
                if (r < 0 || r >= n || c < 0 || c >= n || board[cellOf(r, c, n)] !== side) break;
                if (sign < 0) line.unshift(cellOf(r, c, n));
                else line.push(cellOf(r, c, n));
            }
        }
        if (line.length >= WIN_LEN) return line;
    }
    return null;
}

// 盤上の石の数 { 1: 黒, 2: 白 }
export function countPieces(board) {
    const counts = { 1: 0, 2: 0 };
    board.forEach(v => { if (v) counts[v]++; });
    return counts;
}

/**
 * side が、1回の手番（石2個まで）で勝てるなら、勝つために置く空きマスの並び（1〜2個。いちばん少ないもの）。なければ null
 * 6個の窓に、自分の石が4個以上あり、相手の石がないとき、残りの空きを埋めて勝てる
 */
export function findWinningPlacement(board, side, n = DEFAULT_SIZE) {
    const enemy = otherSide(side);
    let best = null;
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            for (const [dr, dc] of DIRS) {
                const er = r + dr * (WIN_LEN - 1);
                const ec = c + dc * (WIN_LEN - 1);
                if (er < 0 || er >= n || ec < 0 || ec >= n) continue;
                let own = 0;
                const empties = [];
                let blocked = false;
                for (let k = 0; k < WIN_LEN; k++) {
                    const sq = cellOf(r + dr * k, c + dc * k, n);
                    if (board[sq] === side) own++;
                    else if (board[sq] === enemy) { blocked = true; break; } else empties.push(sq);
                }
                if (blocked || own < WIN_LEN - 2) continue;
                if (!best || empties.length < best.length) best = empties;
            }
        }
    }
    return best;
}
