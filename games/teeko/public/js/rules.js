/**
 * 盤の形と、勝ちの並び・動ける先の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 5列×5行の25マス。マスの番号は row * 5 + col（左上が 0、右下が 24）
 * マスの名前は、列 a〜e（左から）と行 1〜5（下から）。左上が a5、右下が e1
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 勝ち：自分の4個が、縦・横・ななめの一直線（4マスが切れ目なく並ぶ）か、2×2の正方形になること
 */

export const COLS = 5;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 4;           // 各自の駒の数（最初は手持ち）
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// マスの座標（x 列 0〜4・y 行 0〜4。y は上から）
export const COORDS = Array.from({ length: CELLS }, (_, pt) => [pt % COLS, Math.floor(pt / COLS)]);

const at = (x, y) => y * COLS + x;
const inside = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS;

export const ptName = (pt) => `${'abcde'[COORDS[pt][0]]}${ROWS - COORDS[pt][1]}`;
export const ptOf = (name) => COORDS.findIndex(([x, y]) => `${'abcde'[x]}${ROWS - y}` === name);

// 隣り合うマス（ななめを含む8方向）
export const NEIGHBORS = COORDS.map(([x, y]) => {
    const list = [];
    for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
            if ((dx || dy) && inside(x + dx, y + dy)) list.push(at(x + dx, y + dy));
        }
    }
    return list;
});

/**
 * 勝ちの並びのすべて：[{ kind: 'line' | 'square', pts }]
 * line は4マスの一直線（横・縦・ななめ。pts は端から端の順）、square は2×2（pts は左上・右上・左下・右下）
 */
export const WIN_SETS = (() => {
    const sets = [];
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
        for (let y = 0; y < ROWS; y++) {
            for (let x = 0; x < COLS; x++) {
                const pts = [0, 1, 2, 3].map(i => [x + dx * i, y + dy * i]);
                if (pts.every(([px, py]) => inside(px, py))) sets.push({ kind: 'line', pts: pts.map(([px, py]) => at(px, py)) });
            }
        }
    }
    for (let y = 0; y + 1 < ROWS; y++) {
        for (let x = 0; x + 1 < COLS; x++) sets.push({ kind: 'square', pts: [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)] });
    }
    return sets;
})();

// 勝ちの並びがそろっていれば、その並び（{ kind, pts }）。なければ null
export function winningSet(board, color) {
    return WIN_SETS.find(set => set.pts.every(pt => board[pt] === color)) ?? null;
}

// あと1つで勝ちになる並び：自分の駒が3つで、残り1マスが空き（そのマスを返す）
export function threatCells(board, color) {
    const cells = new Set();
    for (const { pts } of WIN_SETS) {
        let mine = 0;
        let empty = -1;
        for (const pt of pts) {
            if (board[pt] === color) mine++;
            else if (board[pt] === EMPTY) empty = pt;
        }
        if (mine === 3 && empty >= 0) cells.add(empty);
    }
    return [...cells];
}

export const emptyPoints = (board) => board.reduce((list, s, p) => (s === EMPTY ? [...list, p] : list), []);

// 置ける点：空きのすべて
export const placeOptions = (board) => emptyPoints(board).map(pt => ({ pt }));

// 動かせる手（from → to）。ななめを含む8方向に1マス、空きマスへ
export function moveList(board, color) {
    const list = [];
    board.forEach((s, from) => {
        if (s !== color) return;
        NEIGHBORS[from].forEach(to => { if (board[to] === EMPTY) list.push({ from, to }); });
    });
    return list;
}

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);

export const initialBoard = () => Array(CELLS).fill(EMPTY);
