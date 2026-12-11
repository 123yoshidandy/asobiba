/**
 * 盤の形と、並び・動ける先の判定（DOM に依存しない。ゲーム・画面・CPU・テストで共通に使う）
 *
 * 盤は 6列×5行の30マス。マスの番号は row * 6 + col（左上が 0、右下が 29）
 * マスの名前は、列 a〜f（左から）と行 1〜5（下から）。左上が a5、右下が f1
 * 駒：0 なし／1 白（先手）／2 黒（後手）。先手の席は firstSeat（既定は席0。オンラインでは create に渡される firstSeat で毎回ランダムに決まる）
 *
 * 並び：縦か横に、同じ色の駒が切れ目なく続くこと。「ちょうど3つ」の並びを作ると、相手の駒を取れる（4つ以上は数えない）
 */

export const COLS = 6;
export const ROWS = 5;
export const CELLS = COLS * ROWS;
export const EMPTY = 0;
export const WHITE = 1;
export const BLACK = 2;
export const PIECES = 12;          // 各自の駒の数（最初は手持ち）
export const colorOf = (seat, firstSeat = 0) => (seat === firstSeat ? WHITE : BLACK);
export const other = (color) => 3 - color;
export const COLOR_NAME = { 1: '白', 2: '黒' };

// マスの座標（x 列 0〜5・y 行 0〜4。y は上から）
export const COORDS = Array.from({ length: CELLS }, (_, pt) => [pt % COLS, Math.floor(pt / COLS)]);

export const ptName = (pt) => `${'abcdef'[COORDS[pt][0]]}${ROWS - COORDS[pt][1]}`;
export const ptOf = (name) => COORDS.findIndex(([x, y]) => `${'abcdef'[x]}${ROWS - y}` === name);

// 縦横に隣り合うマス
export const NEIGHBORS = COORDS.map(([x, y]) => {
    const list = [];
    if (y > 0) list.push(at(x, y - 1));
    if (x > 0) list.push(at(x - 1, y));
    if (x < COLS - 1) list.push(at(x + 1, y));
    if (y < ROWS - 1) list.push(at(x, y + 1));
    return list;
});

function at(x, y) {
    return y * COLS + x;
}

/**
 * color の駒が to にあるとして、to を通る横と縦の並びの長さ。h * 10 + v の形で返す（盤は変えない）
 * from は、動かす駒の元のマス（そこは空きとして数える）。置くときは null
 */
export function runsThrough(board, to, color, from = null) {
    const x = to % COLS;
    const y = (to - x) / COLS;
    let h = 1;
    for (let i = x - 1; i >= 0; i--) {
        const q = y * COLS + i;
        if (q === from || board[q] !== color) break;
        h++;
    }
    for (let i = x + 1; i < COLS; i++) {
        const q = y * COLS + i;
        if (q === from || board[q] !== color) break;
        h++;
    }
    let v = 1;
    for (let j = y - 1; j >= 0; j--) {
        const q = j * COLS + x;
        if (q === from || board[q] !== color) break;
        v++;
    }
    for (let j = y + 1; j < ROWS; j++) {
        const q = j * COLS + x;
        if (q === from || board[q] !== color) break;
        v++;
    }
    return h * 10 + v;
}

// 置く・動かした先で、ちょうど3つの並びができるか（取れる並び）
export function makesThree(board, to, color, from = null) {
    const r = runsThrough(board, to, color, from);
    return Math.floor(r / 10) === 3 || r % 10 === 3;
}

// 置くとき：縦か横に4つ以上の並びができるか（置く段階では作れない）
export function makesFourOrMore(board, to, color) {
    const r = runsThrough(board, to, color, null);
    return Math.floor(r / 10) >= 4 || r % 10 >= 4;
}

export const emptyPoints = (board) => board.reduce((list, s, p) => (s === EMPTY ? [...list, p] : list), []);

/**
 * 置ける点。4つ以上の並びができる点には置けない。ただし、どこに置いても4つ以上になるときだけは、空きのどこへでも置ける（行き詰まらないように）
 * 戻り値：[{ pt, three }]（three：置くとちょうど3つの並びができる。置く段階では取れない）
 */
export function placeOptions(board, color) {
    const empties = emptyPoints(board);
    const fine = empties.filter(p => !makesFourOrMore(board, p, color));
    return (fine.length ? fine : empties).map(p => ({ pt: p, three: makesThree(board, p, color) }));
}

// 動かせる手（from → to）。縦横に1マス、空きマスへ
export function moveList(board, color) {
    const list = [];
    board.forEach((s, from) => {
        if (s !== color) return;
        NEIGHBORS[from].forEach(to => { if (board[to] === EMPTY) list.push({ from, to }); });
    });
    return list;
}

// 取れる駒：相手の駒のすべて（並びの中の駒も取れる）
export function removableFor(board, victim) {
    const all = [];
    board.forEach((s, p) => { if (s === victim) all.push(p); });
    return all;
}

// いま盤にそろっている、ちょうど3つの並び（色と3マスの組）。画面で金の線を引く
export function formedLines(board) {
    const lines = [];
    const scan = (cells) => {
        let i = 0;
        while (i < cells.length) {
            const color = board[cells[i]];
            let j = i;
            while (j + 1 < cells.length && color !== EMPTY && board[cells[j + 1]] === color) j++;
            if (color !== EMPTY && j - i + 1 === 3) lines.push({ color, pts: cells.slice(i, j + 1) });
            i = j + 1;
        }
    };
    for (let y = 0; y < ROWS; y++) scan(Array.from({ length: COLS }, (_, x) => at(x, y)));
    for (let x = 0; x < COLS; x++) scan(Array.from({ length: ROWS }, (_, y) => at(x, y)));
    return lines;
}

export const countOn = (board, color) => board.reduce((n, s) => n + (s === color ? 1 : 0), 0);

export const initialBoard = () => Array(CELLS).fill(EMPTY);
