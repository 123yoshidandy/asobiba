/**
 * 盤と石の返し方（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は n×n（n は 6・8・10。既定は 8）。マスの番号は r*n+c（r は上から、c は左から）。棋譜の名前は列 a〜・行 1〜（a1 が左上）
 * 盤の大きさ n は、盤の長さから決める（関数に大きさを渡さなくてよい）
 * 石：0 空き／1 黒／2 白。黒が先手。黒の席は blackSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 * 最初の配置は標準の向き：真ん中の4マスで、黒が右上と左下、白が左上と右下（8×8 なら黒が e4・d5、白が d4・e5）
 */

export const SIZES = [6, 8, 10];
export const SIZE = 8;     // 既定
export const CELLS = 64;
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const colorOf = (seat, blackSeat = 0) => (seat === blackSeat ? BLACK : WHITE);
export const other = (color) => 3 - color;

const DIRS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];

export const sizeOf = (board) => Math.round(Math.sqrt(board.length));
export const sqName = (sq, size = SIZE) => `${'abcdefghij'[sq % size]}${Math.floor(sq / size) + 1}`;
export const sqOf = (name, size = SIZE) => (Number(name.slice(1)) - 1) * size + (name.charCodeAt(0) - 97);

export function initialBoard(size = SIZE) {
    const board = Array(size * size).fill(EMPTY);
    const h = size / 2;
    board[(h - 1) * size + h - 1] = WHITE;
    board[(h - 1) * size + h] = BLACK;
    board[h * size + h - 1] = BLACK;
    board[h * size + h] = WHITE;
    return board;
}

// color が sq に置いたときに返る石（8方向）。置けないなら空の配列
export function flipsFor(board, sq, color) {
    if (board[sq] !== EMPTY) return [];
    const size = sizeOf(board);
    const r0 = Math.floor(sq / size);
    const c0 = sq % size;
    const opp = other(color);
    const flips = [];
    for (const [dr, dc] of DIRS) {
        const line = [];
        let r = r0 + dr;
        let c = c0 + dc;
        while (r >= 0 && r < size && c >= 0 && c < size && board[r * size + c] === opp) {
            line.push(r * size + c);
            r += dr;
            c += dc;
        }
        if (line.length && r >= 0 && r < size && c >= 0 && c < size && board[r * size + c] === color) flips.push(...line);
    }
    return flips;
}

export function legalMoves(board, color) {
    const list = [];
    for (let sq = 0; sq < board.length; sq++) if (flipsFor(board, sq, color).length) list.push(sq);
    return list;
}

// 置いたあとの盤（もとの盤は変えない）と返った石
export function applyMove(board, sq, color) {
    const flips = flipsFor(board, sq, color);
    const next = [...board];
    next[sq] = color;
    flips.forEach(f => { next[f] = color; });
    return { board: next, flips };
}

export function countStones(board) {
    let black = 0;
    let white = 0;
    board.forEach(s => {
        if (s === BLACK) black++;
        else if (s === WHITE) white++;
    });
    return { black, white, empty: board.length - black - white };
}
