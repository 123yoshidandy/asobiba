/**
 * 盤と、4つ並びの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 横7列 × 縦6段。マスの番号は r*7+c（r は上から 0〜5、c は左から 0〜6）。コマは列の一番下の空きに落ちる
 * コマ：0 空き／1 赤／2 黄。赤が先手。赤の席は redSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 */

export const COLS = 7;
export const ROWS = 6;
export const CELLS = COLS * ROWS;
export const EMPTY = 0;
export const RED = 1;
export const YELLOW = 2;
export const colorOf = (seat, redSeat = 0) => (seat === redSeat ? RED : YELLOW);
export const other = (color) => 3 - color;

export const rowOf = (sq) => Math.floor(sq / COLS);
export const colOf = (sq) => sq % COLS;
export const cellOf = (row, col) => row * COLS + col;

// 横・縦・右下がり・右上がり
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

export const emptyBoard = () => Array(CELLS).fill(EMPTY);

// col に落としたときに止まる段（一番下の空き）。列が埋まっていれば -1
export function dropRow(board, col) {
    for (let row = ROWS - 1; row >= 0; row--) if (board[cellOf(row, col)] === EMPTY) return row;
    return -1;
}

// コマを落とせる列（左から）
export function legalColumns(board) {
    const list = [];
    for (let col = 0; col < COLS; col++) if (board[cellOf(0, col)] === EMPTY) list.push(col);
    return list;
}

// color が col に落としたあとの盤（もとの盤は変えない）と、止まったマス。落とせないなら null
export function applyDrop(board, col, color) {
    const row = dropRow(board, col);
    if (row < 0) return null;
    const next = [...board];
    const sq = cellOf(row, col);
    next[sq] = color;
    return { board: next, sq, row };
}

// sq のコマを含む、4つ以上並んだ線のマス（なければ null）。4方向のうち、並びが一番長い線を返す
export function winLineAt(board, sq) {
    const color = board[sq];
    if (color === EMPTY) return null;
    const r0 = rowOf(sq);
    const c0 = colOf(sq);
    let best = null;
    for (const [dr, dc] of DIRS) {
        const line = [sq];
        for (const sign of [1, -1]) {
            let r = r0 + dr * sign;
            let c = c0 + dc * sign;
            while (r >= 0 && r < ROWS && c >= 0 && c < COLS && board[cellOf(r, c)] === color) {
                line.push(cellOf(r, c));
                r += dr * sign;
                c += dc * sign;
            }
        }
        if (line.length >= 4 && (!best || line.length > best.length)) best = line;
    }
    return best ? best.sort((a, b) => a - b) : null;
}

export const isFull = (board) => board.every(s => s !== EMPTY);

export function countDiscs(board) {
    let red = 0;
    let yellow = 0;
    board.forEach(s => {
        if (s === RED) red++;
        else if (s === YELLOW) yellow++;
    });
    return { red, yellow, empty: CELLS - red - yellow };
}
