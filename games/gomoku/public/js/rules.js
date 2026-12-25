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

// カロ：sq の石を通る方向 (dr, dc) の並びが勝ちになるか
// ちょうど5つは、両端を相手の石で止められていると勝ちにならない（盤の端と穴は、止めた数に入れない）。6つ以上は勝ち
export function caroWins(board, size, sq, dr, dc, color, { wrap = false } = {}) {
    const ahead = run(board, size, sq, dr, dc, color, { wrap });
    const back = run(board, size, sq, -dr, -dc, color, { wrap, limit: size - 1 - ahead });
    const length = back + ahead + 1;
    if (length !== WIN_LENGTH) return length > WIN_LENGTH;
    const stopped = (step) => {
        let r = Math.floor(sq / size) + dr * step;
        let c = (sq % size) + dc * step;
        if (wrap) {
            r = wrapped(r, size);
            c = wrapped(c, size);
        } else if (r < 0 || r >= size || c < 0 || c >= size) return false;
        const stone = board[r * size + c];
        return stone !== EMPTY && stone !== HOLE && stone !== color;
    };
    return !(stopped(ahead + 1) && stopped(-back - 1));
}

// sq の石を含む5つ以上の並び（石の番号の配列。いちばん長い並び）。なければ null
// exact：ちょうど5つの並びだけ（連珠の黒。長連は勝ちにしない）
export function winningLine(board, size, sq, { wrap = false, exact = false, caro = false } = {}) {
    const color = board[sq];
    if (color !== BLACK && color !== WHITE && color !== RED) return null;
    let best = null;
    for (const [dr, dc] of DIRECTIONS) {
        const ahead = run(board, size, sq, dr, dc, color, { wrap });
        const back = run(board, size, sq, -dr, -dc, color, { wrap, limit: size - 1 - ahead });
        if (back + ahead + 1 < WIN_LENGTH || (best && back + ahead + 1 <= best.length)) continue;
        if (exact && back + ahead + 1 !== WIN_LENGTH) continue;
        if (caro && !caroWins(board, size, sq, dr, dc, color, { wrap })) continue;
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

// ---- 連珠（黒の禁じ手：三々・四々・長連） ----
// 黒は、ちょうど5つで勝ち。6つ以上（長連）は禁じ手。五になる手は、ほかの禁じ手より優先する。白に禁じ手はない

export const FOUL_NAME = { overline: '長連', fours: '四々', threes: '三々' };

// board に黒を置いた sq を通る、方向 (dr, dc) の続きの数（sq を含む）
const span = (board, size, sq, dr, dc) => 1 + run(board, size, sq, dr, dc, BLACK) + run(board, size, sq, -dr, -dc, BLACK);

// sq（黒を置いた盤）の方向 (dr, dc) で、step 先の点（盤の外は -1）
function offset(size, sq, dr, dc, step) {
    const r = Math.floor(sq / size) + dr * step;
    const c = (sq % size) + dc * step;
    return r < 0 || r >= size || c < 0 || c >= size ? -1 : r * size + c;
}

// sq と p が、p を黒にしたとき同じ続きに入るか
function joined(board, size, sq, step, dr, dc) {
    for (let i = Math.sign(step); i !== step; i += Math.sign(step)) if (board[offset(size, sq, dr, dc, i)] !== BLACK) return false;
    return true;
}

// sq を通る続きの石（黒）。step の順
function group(board, size, sq, dr, dc) {
    const back = run(board, size, sq, -dr, -dc, BLACK);
    const ahead = run(board, size, sq, dr, dc, BLACK);
    return Array.from({ length: back + ahead + 1 }, (_, i) => offset(size, sq, dr, dc, i - back));
}

// board（sq は黒を置いた状態）の方向 (dr, dc) にある四の数（あと1つでちょうど五になる、4つの石の組の数）
function countFours(board, size, sq, dr, dc) {
    const found = new Set();
    for (let step = -4; step <= 4; step++) {
        const p = offset(size, sq, dr, dc, step);
        if (p < 0 || board[p] !== EMPTY || !joined(board, size, sq, step, dr, dc)) continue;
        board[p] = BLACK;
        if (span(board, size, sq, dr, dc) === 5) found.add(group(board, size, sq, dr, dc).filter(x => x !== p).join());
        board[p] = EMPTY;
    }
    return found.size;
}

// いまの続きが、両端のどちらに置いてもちょうど五になる4つ（達四）か
function isStraightFour(board, size, sq, dr, dc) {
    const stones = group(board, size, sq, dr, dc);
    if (stones.length !== 4) return false;
    const first = stones[0];
    return [offset(size, first, dr, dc, -1), offset(size, first, dr, dc, 4)].every(end => {
        if (end < 0 || board[end] !== EMPTY) return false;
        board[end] = BLACK;
        const five = span(board, size, end, dr, dc) === 5;
        board[end] = EMPTY;
        return five;
    });
}

// 方向 (dr, dc) の三の数。三は「打てる点に1つ足すと達四になる」もの（足す点が禁じ手なら数えない＝見せかけの三）
function countThrees(board, size, sq, dr, dc, depth) {
    const found = new Set();
    for (let step = -3; step <= 3; step++) {
        const p = offset(size, sq, dr, dc, step);
        if (p < 0 || board[p] !== EMPTY || !joined(board, size, sq, step, dr, dc)) continue;
        board[p] = BLACK;
        const key = isStraightFour(board, size, sq, dr, dc) ? group(board, size, sq, dr, dc).filter(x => x !== p).join() : null;
        board[p] = EMPTY;
        if (key !== null && !found.has(key) && !renjuFoul(board, size, p, depth + 1)) found.add(key);
    }
    return found.size;
}

// 読みの深さの上限（三の中の三。実戦の形ではここまで重ならない）
const FOUL_DEPTH = 6;

// 黒が空き sq に置くと禁じ手か。禁じ手なら 'overline'・'fours'・'threes'、打てるなら null
export function renjuFoul(board, size, sq, depth = 0) {
    if (board[sq] !== EMPTY) return null;
    // 近くに黒が足りない点は調べない
    let pairs = 0;
    let many = false;
    for (const [dr, dc] of DIRECTIONS) {
        let near = 0;
        for (let step = -5; step <= 5; step++) {
            const p = step ? offset(size, sq, dr, dc, step) : -1;
            if (p >= 0 && board[p] === BLACK) near++;
        }
        if (near >= 2) pairs++;
        if (near >= 4) many = true;
    }
    if (pairs < 2 && !many) return null;
    board[sq] = BLACK;
    let foul = null;
    const spans = DIRECTIONS.map(([dr, dc]) => span(board, size, sq, dr, dc));
    if (!spans.includes(5)) {
        if (spans.some(n => n > 5)) foul = 'overline';
        else if (DIRECTIONS.reduce((n, [dr, dc]) => n + countFours(board, size, sq, dr, dc), 0) >= 2) foul = 'fours';
        else if (depth < FOUL_DEPTH) {
            let threes = 0;
            for (const [dr, dc] of DIRECTIONS) {
                threes += countThrees(board, size, sq, dr, dc, depth);
                if (threes >= 2) break;
            }
            if (threes >= 2) foul = 'threes';
        }
    }
    board[sq] = EMPTY;
    return foul;
}
