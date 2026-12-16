/**
 * 盤の形と、動ける先・取れる駒の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 5列×5行の25マス。マスの番号は row * 5 + col（左上が 0、右下が 24。中央は 12）
 * マスの名前は、列 a〜e（左から）と行 1〜5（下から）。左上が a5、右下が e1、中央が c3
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 動き：縦か横の隣の空きマスへ1マス（ななめには動かない）
 * 取り：動かした駒（to）の縦か横の隣に相手の駒があり、そのさらに隣（同じ向き）に自分の駒があれば、その相手の駒を取る（4方向を同時に）
 */

export const COLS = 5;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const CENTER = 12;           // 置く間は空けておく中央のマス
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 12;           // 各自の駒の数（最初は手持ち）
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// マスの座標（x 列 0〜4・y 行 0〜4。y は上から）
export const COORDS = Array.from({ length: CELLS }, (_, pt) => [pt % COLS, Math.floor(pt / COLS)]);

const at = (x, y) => y * COLS + x;
const inside = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;

export const ptName = (pt) => `${'abcde'[COORDS[pt][0]]}${ROWS - COORDS[pt][1]}`;
export const ptOf = (name) => COORDS.findIndex(([x, y]) => `${'abcde'[x]}${ROWS - y}` === name);

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];

// 隣り合うマス（縦と横の4方向）
export const NEIGHBORS = COORDS.map(([x, y]) => DIRS.filter(([dx, dy]) => inside(x + dx, y + dy)).map(([dx, dy]) => at(x + dx, y + dy)));

// 挟みの組：[{ near, far }]（各マスから、縦横の1つ隣と2つ隣）。to に駒を動かしたとき、near が相手・far が自分なら near を取る
export const LINES = COORDS.map(([x, y]) => DIRS
    .filter(([dx, dy]) => inside(x + 2 * dx, y + 2 * dy))
    .map(([dx, dy]) => ({ near: at(x + dx, y + dy), far: at(x + 2 * dx, y + 2 * dy) })));

// color の駒が to に動いた（board にはもう置いてある）とき、取れる相手の駒のマス
export function capturedBy(board, color, to) {
    const foe = other(color);
    const list = [];
    for (const { near, far } of LINES[to]) {
        if (board[near] === foe && board[far] === color) list.push(near);
    }
    return list;
}

export const emptyPoints = (board) => board.reduce((list, s, p) => (s === EMPTY ? [...list, p] : list), []);

// 置ける点：中央をのぞく空きのすべて
export const placeOptions = (board) => emptyPoints(board).filter(pt => pt !== CENTER).map(pt => ({ pt }));

// 動かせる手（from → to）。縦か横に1マス、空きマスへ。only を渡すと、その駒だけ。capturing なら、取れる手だけ
export function moveList(board, color, { only = null, capturing = false } = {}) {
    const list = [];
    board.forEach((s, from) => {
        if (s !== color || (only !== null && from !== only)) return;
        NEIGHBORS[from].forEach(to => {
            if (board[to] !== EMPTY) return;
            if (capturing) {
                board[from] = EMPTY;
                board[to] = color;
                const hit = capturedBy(board, color, to).length > 0;
                board[to] = EMPTY;
                board[from] = color;
                if (!hit) return;
            }
            list.push({ from, to });
        });
    });
    return list;
}

// 動かせる駒がない人が取り除ける、相手の駒：自分の駒の隣にある相手の駒（取り除くと、自分の駒が動けるようになる）
export function removeOptions(board, color) {
    const list = [];
    board.forEach((s, pt) => {
        if (s === EMPTY || s === color) return;
        if (NEIGHBORS[pt].some(q => board[q] === color)) list.push({ pt });
    });
    return list;
}

// 動かす段階の局面（盤・手番の席・続けて動かす駒）の数値（CPU が「前に出た局面」を避けるための印。同じ局面の数えは、ゲームが文字の鍵で行う）
export function positionHash(board, seat, chain = null) {
    let h = 2166136261 ^ (seat + 1) ^ (((chain ?? -1) + 2) << 4);
    for (let i = 0; i < board.length; i++) h = Math.imul(h ^ (board[i] + 1), 16777619);
    return h >>> 0;
}

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);

export const initialBoard = () => Array(CELLS).fill(EMPTY);
