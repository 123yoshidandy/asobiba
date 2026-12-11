/**
 * 盤の形と、駒の動き・跳び越えの判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 6列×5行の30マス。マスの番号は row * 6 + col（左上が 0、右下が 29）
 * マスの名前は、列 a〜f（左から）と行 1〜5（下から）。左上が a5、右下が f1
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 動き：縦か横に1マス、空きマスへ歩く。または、縦か横に隣り合う相手の駒を跳び越えて、すぐ先の空きマスへ着く（跳び越した駒を取る）
 */

export const COLS = 6;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 12;          // 各自の駒の数（最初は全部が手持ち）
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// マスの座標（x 列 0〜5・y 行 0〜4。y は上から）
export const COORDS = Array.from({ length: CELLS }, (_, pt) => [pt % COLS, Math.floor(pt / COLS)]);

export const ptName = (pt) => `${'abcdef'[COORDS[pt][0]]}${ROWS - COORDS[pt][1]}`;
export const ptOf = (name) => COORDS.findIndex(([x, y]) => `${'abcdef'[x]}${ROWS - y}` === name);

const at = (x, y) => y * COLS + x;

// 縦横に隣り合うマス
export const NEIGHBORS = COORDS.map(([x, y]) => {
    const list = [];
    if (y > 0) list.push(at(x, y - 1));
    if (x > 0) list.push(at(x - 1, y));
    if (x < COLS - 1) list.push(at(x + 1, y));
    if (y < ROWS - 1) list.push(at(x, y + 1));
    return list;
});

// 跳び越し：[越えるマス, 着くマス] の組（縦横に2マス先まで盤の中にあるもの）
export const JUMPS = COORDS.map(([x, y]) => {
    const list = [];
    if (y > 1) list.push([at(x, y - 1), at(x, y - 2)]);
    if (x > 1) list.push([at(x - 1, y), at(x - 2, y)]);
    if (x < COLS - 2) list.push([at(x + 1, y), at(x + 2, y)]);
    if (y < ROWS - 2) list.push([at(x, y + 1), at(x, y + 2)]);
    return list;
});

export const emptyPoints = (board) => board.reduce((list, s, p) => (s === EMPTY ? [...list, p] : list), []);

/**
 * color の動かせる手（from → to）。縦横に1マス歩く（over は null）か、相手の駒を跳び越す（over が跳び越すマス）
 */
export function moveList(board, color) {
    const foe = other(color);
    const list = [];
    board.forEach((s, from) => {
        if (s !== color) return;
        NEIGHBORS[from].forEach(to => { if (board[to] === EMPTY) list.push({ from, to, over: null }); });
        JUMPS[from].forEach(([over, to]) => { if (board[over] === foe && board[to] === EMPTY) list.push({ from, to, over }); });
    });
    return list;
}

// 盤の上にある color の駒のマス（取る駒の候補。跳び越したあとの追加の1つは、盤の上のどの駒でもよい）
export function piecesOf(board, color) {
    const all = [];
    board.forEach((s, p) => { if (s === color) all.push(p); });
    return all;
}

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);

/**
 * 局面の識別（同じ局面が3回出たら引き分け）に使う32ビットの値：盤・手持ち（白・黒）・次の手番の色から作る
 * ゲームの進行と CPU の読み（同じ局面に戻る手を避ける）で、同じ値を使う
 */
export function positionHash(board, handWhite, handBlack, nextColor) {
    let h = 0x811C9DC5;
    const mix = (v) => { h = Math.imul(h ^ v, 0x01000193); };
    for (let i = 0; i < board.length; i++) mix(board[i] + 1);
    mix(handWhite + 17);
    mix(handBlack + 41);
    mix(nextColor + 71);
    return h >>> 0;
}

export const initialBoard = () => Array(CELLS).fill(EMPTY);
