/**
 * 五目並べの盤と、並びの判定（DOM に依存しない）
 * 盤は長さ size×size の配列（行ごと。0 空き・1 黒・2 白）。点の番号は 行×size＋列
 * 自由ルール：縦・横・斜めのどれかに、自分の石が5つ以上（長連を含む）並んだら勝ち。禁じ手はない
 */

import { createRandom } from './random.js';

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const HOLE = 3;                   // 穴（石を置けない点。並びもそこで切れる）
export const RED = 4;                    // 3人で遊ぶときの3色め
export const SIZES = [15, 10];          // 15路（ふつうの五目並べ）と、10路（前の版の盤）
export const WIN_LENGTH = 5;
export const COLOR_NAME = { [BLACK]: '黒', [WHITE]: '白', [RED]: '赤' };
export const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]];   // 横・縦・右下がり・右上がり

export const opponent = (color) => 3 - color;
export const createBoard = (size) => new Array(size * size).fill(EMPTY);

// 列は A〜、行は下から 1〜（15路の真ん中は H8）
const LETTERS = 'ABCDEFGHIJKLMNOPQRS';
export function sqName(sq, size) {
    return `${LETTERS[sq % size]}${size - Math.floor(sq / size)}`;
}

// 盤の目印の点（15路は天元と4つの星、10路は4つ）
export function starPoints(size) {
    const at = (r, c) => r * size + c;
    if (size === 15) return [at(3, 3), at(3, 11), at(7, 7), at(11, 3), at(11, 11)];
    if (size === 10) return [at(2, 2), at(2, 7), at(7, 2), at(7, 7)];
    return [];
}

// 最初の一手に打つ点（盤の真ん中。偶数の盤は真ん中の4点の左上）
export const centerPoint = (size) => Math.floor((size - 1) / 2) * size + Math.floor((size - 1) / 2);

// 端がつながる盤（wrap）では、盤の外は反対の端
const wrapped = (v, size) => ((v % size) + size) % size;

// sq の石から、方向 (dr, dc) に同じ色が何個続くか（sq は数えない）。limit：数える上限（端がつながる盤で1周しないように）
export function run(board, size, sq, dr, dc, color, { wrap = false, limit = size - 1 } = {}) {
    let r = Math.floor(sq / size) + dr;
    let c = (sq % size) + dc;
    let n = 0;
    while (n < limit) {
        if (wrap) {
            r = wrapped(r, size);
            c = wrapped(c, size);
        } else if (r < 0 || r >= size || c < 0 || c >= size) break;
        if (board[r * size + c] !== color) break;
        n++;
        r += dr;
        c += dc;
    }
    return n;
}

// sq の石を含む5つ以上の並び（石の番号の配列。いちばん長い並び）。なければ null
export function winningLine(board, size, sq, { wrap = false } = {}) {
    const color = board[sq];
    if (color !== BLACK && color !== WHITE && color !== RED) return null;
    let best = null;
    for (const [dr, dc] of DIRECTIONS) {
        const ahead = run(board, size, sq, dr, dc, color, { wrap });
        const back = run(board, size, sq, -dr, -dc, color, { wrap, limit: size - 1 - ahead });
        if (back + ahead + 1 < WIN_LENGTH || (best && back + ahead + 1 <= best.length)) continue;
        const r0 = Math.floor(sq / size) - back * dr;
        const c0 = (sq % size) - back * dc;
        best = Array.from({ length: back + ahead + 1 }, (_, i) => wrapped(r0 + i * dr, size) * size + wrapped(c0 + i * dc, size));
    }
    return best;
}

export const isFull = (board) => !board.includes(EMPTY);

// ---- 盤の形 ----

// plain はふつう（記録に入れない）。name は結果などに出す名前
export const FIELDS = {
    plain: { label: 'ふつうの盤', name: 'ふつう', desc: '' },
    torus: { label: '端がつながる', name: '端がつながる', desc: '上と下、左と右の端がつながる。並びは端をまたいでよい' },
    gravity: { label: '重力', name: '重力', desc: '石は列のいちばん下の空きに落ちる（大きな四目並べ）。消える石とは組み合わせない' },
    holes: { label: '穴あき', name: '穴あき', desc: '置けない穴が、対局ごとに点対称に開く' }
};
export const HOLE_COUNT = { 15: 12, 10: 6 };

// 穴の点（シードから決める。真ん中は空けて、点対称の2つずつ）
export function holeSquares(size, seed) {
    const random = createRandom((seed ^ 0x5bd1e995) >>> 0);
    const center = centerPoint(size);
    const holes = new Set();
    while (holes.size < HOLE_COUNT[size]) {
        const sq = Math.floor(random() * size * size);
        const mirror = size * size - 1 - sq;
        if (sq === center || mirror === center || sq === mirror) continue;
        holes.add(sq);
        holes.add(mirror);
    }
    return [...holes].sort((a, b) => a - b);
}

// 重力で、その列の次に石が入る点（いっぱいなら null）
export function landingPoint(board, size, col) {
    for (let r = size - 1; r >= 0; r--) if (board[r * size + col] === EMPTY) return r * size + col;
    return null;
}

// 石を置ける点
export function playableSquares(board, size, field = 'plain') {
    if (field === 'gravity') {
        return Array.from({ length: size }, (_, col) => landingPoint(board, size, col)).filter(sq => sq !== null).sort((a, b) => a - b);
    }
    const list = [];
    board.forEach((c, sq) => { if (c === EMPTY) list.push(sq); });
    return list;
}
