/**
 * 盤と、4つ並びの判定（DOM に依存しない。ゲーム・画面・テストで共通に使う。CPU は速さのために engine.js を使う）
 *
 * 盤は 横7列 × 縦6段（標準）。5列×4段・8列×7段も選べる（連結数は4のまま）。マスの番号は r*列数+c（r は上から、c は左から）。コマは列の一番下の空きに落ちる
 * 盤の大きさは、盤の長さから決める（20・42・56 のどれか。関数に大きさを渡さなくてよい）
 * コマ：0 空き／1 赤／2 黄（3人のときは 3 緑も）。赤が先手。赤の席は redSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 */

// 盤の大きさ（options.size の名前は「列×段」）。標準は 7x6
export const BOARD_SIZES = {
    '5x4': { cols: 5, rows: 4, label: '5×4' },
    '7x6': { cols: 7, rows: 6, label: '7×6' },
    '8x7': { cols: 8, rows: 7, label: '8×7' }
};
export const DEFAULT_SIZE = '7x6';
export const CONNECT = 4;

export const COLS = BOARD_SIZES[DEFAULT_SIZE].cols;
export const ROWS = BOARD_SIZES[DEFAULT_SIZE].rows;
export const CELLS = COLS * ROWS;
export const EMPTY = 0;
export const RED = 1;
export const YELLOW = 2;
export const colorOf = (seat, redSeat = 0) => (seat === redSeat ? RED : YELLOW);
export const other = (color) => 3 - color;
export const GREEN = 3;
// 3人は、赤の席から順に赤・黄・緑
export const colorFor = (seat, redSeat = 0, three = false) => (three ? ((seat - redSeat + 3) % 3) + 1 : colorOf(seat, redSeat));

// 3人の盤（大きさは選べない。自己対戦で、打つ順の有利がいちばん小さくなる大きさにした。README）
export const THREE_BOARD = { cols: 9, rows: 7 };

// 盤の長さから、列数と段数を決める（長さは大きさごとに違う）
const DIMS_BY_LENGTH = new Map([...Object.values(BOARD_SIZES), THREE_BOARD].map(({ cols, rows }) => [cols * rows, { cols, rows }]));
export const dimsOf = (board) => DIMS_BY_LENGTH.get(board.length) ?? { cols: COLS, rows: ROWS };

export const rowOf = (sq, cols = COLS) => Math.floor(sq / cols);
export const colOf = (sq, cols = COLS) => sq % cols;
export const cellOf = (row, col, cols = COLS) => row * cols + col;

// 横・縦・右下がり・右上がり
const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

export const emptyBoard = (size = DEFAULT_SIZE) => Array(BOARD_SIZES[size].cols * BOARD_SIZES[size].rows).fill(EMPTY);

// col に落としたときに止まる段（一番下の空き）。列が埋まっていれば -1
export function dropRow(board, col) {
    const { cols, rows } = dimsOf(board);
    for (let row = rows - 1; row >= 0; row--) if (board[cellOf(row, col, cols)] === EMPTY) return row;
    return -1;
}

// コマを落とせる列（左から）
export function legalColumns(board) {
    const { cols } = dimsOf(board);
    const list = [];
    for (let col = 0; col < cols; col++) if (board[cellOf(0, col, cols)] === EMPTY) list.push(col);
    return list;
}

// color が col に落としたあとの盤（もとの盤は変えない）と、止まったマス。落とせないなら null
export function applyDrop(board, col, color) {
    const row = dropRow(board, col);
    if (row < 0) return null;
    const next = [...board];
    const sq = cellOf(row, col, dimsOf(board).cols);
    next[sq] = color;
    return { board: next, sq, row };
}

// sq のコマを含む、4つ以上並んだ線のマス（なければ null）。4方向のうち、並びが一番長い線を返す
export function winLineAt(board, sq) {
    const color = board[sq];
    if (color === EMPTY) return null;
    const { cols, rows } = dimsOf(board);
    const r0 = rowOf(sq, cols);
    const c0 = colOf(sq, cols);
    let best = null;
    for (const [dr, dc] of DIRS) {
        const line = [sq];
        for (const sign of [1, -1]) {
            let r = r0 + dr * sign;
            let c = c0 + dc * sign;
            while (r >= 0 && r < rows && c >= 0 && c < cols && board[cellOf(r, c, cols)] === color) {
                line.push(cellOf(r, c, cols));
                r += dr * sign;
                c += dc * sign;
            }
        }
        if (line.length >= CONNECT && (!best || line.length > best.length)) best = line;
    }
    return best ? best.sort((a, b) => a - b) : null;
}

// 下から抜ける：col の一番下のコマが color か
export function canPop(board, col, color) {
    const { cols, rows } = dimsOf(board);
    return board[cellOf(rows - 1, col, cols)] === color;
}

// col の一番下のコマを抜いて、上のコマを1段落とした盤（もとの盤は変えない）
export function popColumn(board, col) {
    const { cols, rows } = dimsOf(board);
    const next = [...board];
    for (let row = rows - 1; row > 0; row--) next[cellOf(row, col, cols)] = next[cellOf(row - 1, col, cols)];
    next[cellOf(0, col, cols)] = EMPTY;
    return next;
}

// color の4つ以上の並びがあれば、その線のマス（なければ null）。コマがまとめて動いたあとに使う
export function lineOf(board, color) {
    for (let sq = 0; sq < board.length; sq++) {
        const line = board[sq] === color ? winLineAt(board, sq) : null;
        if (line) return line;
    }
    return null;
}

export const isFull = (board) => board.every(s => s !== EMPTY);

// ---- 四方から：上下左右の端から差し込む。コマは、次のコマか向こうの端の手前まで進んで止まる ----

export const SIDES = ['top', 'bottom', 'left', 'right'];

// side の line（上下は列、左右は段）から差し込んだコマが止まるマス。入口がふさがっていれば -1
export function entrySquare(board, side, line) {
    const { cols, rows } = dimsOf(board);
    const vertical = side === 'top' || side === 'bottom';
    const length = vertical ? rows : cols;
    if (!SIDES.includes(side) || !Number.isInteger(line) || line < 0 || line >= (vertical ? cols : rows)) return -1;
    let stop = -1;
    for (let i = 0; i < length; i++) {
        const at = side === 'top' || side === 'left' ? i : length - 1 - i;
        const sq = vertical ? cellOf(at, line, cols) : cellOf(line, at, cols);
        if (board[sq] !== EMPTY) break;
        stop = sq;
    }
    return stop;
}

// 差し込める所（上・下・左・右の順）。違う入口でも、同じマスに止まることがある
export function legalPushes(board) {
    const { cols, rows } = dimsOf(board);
    const list = [];
    for (const side of SIDES) {
        const lines = side === 'top' || side === 'bottom' ? cols : rows;
        for (let line = 0; line < lines; line++) {
            const sq = entrySquare(board, side, line);
            if (sq >= 0) list.push({ side, line, sq });
        }
    }
    return list;
}

export function countDiscs(board) {
    let red = 0;
    let yellow = 0;
    let green = 0;
    board.forEach(s => {
        if (s === RED) red++;
        else if (s === YELLOW) yellow++;
        else if (s === GREEN) green++;
    });
    return { red, yellow, ...(green ? { green } : {}), empty: board.length - red - yellow - green };
}
