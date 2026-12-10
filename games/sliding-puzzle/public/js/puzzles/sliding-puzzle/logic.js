/**
 * スライドパズルのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 盤：size × size のマス（行ごとに 0 から数える）。1 〜 size²-1 の数字のタイルと、空きマス 1 つ（0）
 * 完成：左上から順に 1, 2, 3 … と並び、右下が空きマス
 * 問題：{ size, tiles: [size² 個。0 が空きマス] }（解ける配置だけ。答えは入れない）
 * 状態：{ moves: [cell …] }（これまでの手。cell は、動かしたタイルがあったマス。その手でタイルは空きマスに入る）
 *       タイルの位置は、問題に手を順に当てて求める＝状態と盤が食い違わない
 * 入力：{ cell }  そのマスのタイルを押す。空きマスと同じ行か列にあれば、間のタイルもまとめて1枚ずつ空きマスのほうへ動かす
 *       { dir }   'up' | 'down' | 'left' | 'right'。その向きに、空きマスのとなりのタイル1枚を動かす（矢印キー用）
 *
 * 解ける判定：転倒数（数字の並びで、大きい数が小さい数より前にある組の数）の偶奇で決まる
 *   盤の幅が奇数：転倒数が偶数なら解ける
 *   盤の幅が偶数：転倒数 + 空きマスの行（上から数えて 0 から）が奇数なら解ける（完成の盤は 0 + 3 = 奇数）
 * ヒントは、今の盤からの手順を探してその最初の1手を出す
 *   3×3：IDA*（マンハッタン距離 + 線の競合）で、いつも最短の手順
 *   4×4：同じ IDA* を、探す数の上限つきで試す。上限に収まれば最短。収まらなければ、ヒューリスティックを1.5倍にした IDA*（最短に近い手順）、それも収まらなければ段階解法
 *   5×5：段階解法（上の行から1枚ずつ（行の最後の2枚は組で）、最後の2行は列ごとに2枚の組で、最後の2×2を並べる。最短ではない）
 */

import { createRandom, shuffle } from '../../random.js';

export const SIZES = { easy: 3, normal: 4, hard: 5 };
// 作る問題が、ほぼ並んでいる（簡単すぎる）ことを避ける：タイルの目的地までの距離（マンハッタン距離）の合計の下限
export const MIN_DISTANCE = { easy: 8, normal: 24, hard: 56 };
// 探すノードの数の上限（最短を探す・重み 1.5 で探す）。上限を超えたら、次の方法にする
const NODE_LIMIT = { 3: [3000000], 4: [60000, 400000] };
const NEAR_WEIGHT = 1.5;
const CACHE_LIMIT = 20000;

export const DIRECTIONS = {
    up: [-1, 0],
    down: [1, 0],
    left: [0, -1],
    right: [0, 1]
};

export const goalTiles = (size) => Array.from({ length: size * size }, (_, i) => (i === size * size - 1 ? 0 : i + 1));

// 転倒数（空きマスを除く）
function inversions(tiles) {
    let count = 0;
    for (let i = 0; i < tiles.length; i++) {
        if (!tiles[i]) continue;
        for (let j = i + 1; j < tiles.length; j++) if (tiles[j] && tiles[j] < tiles[i]) count++;
    }
    return count;
}

export function isSolvable(size, tiles) {
    const inv = inversions(tiles);
    if (size % 2 === 1) return inv % 2 === 0;
    return (inv + Math.floor(tiles.indexOf(0) / size)) % 2 === 1;
}

// 問題として正しいか（大きさ・並び・解けるか）
export function validPuzzle(puzzle) {
    const size = puzzle?.size;
    const tiles = puzzle?.tiles;
    if (!Number.isInteger(size) || size < 2 || size > 6 || !Array.isArray(tiles) || tiles.length !== size * size) return false;
    const seen = new Set(tiles);
    if (seen.size !== tiles.length || !tiles.every(v => Number.isInteger(v) && v >= 0 && v < size * size)) return false;
    return isSolvable(size, tiles);
}

// タイルの目的地までの距離の合計
export function manhattan(size, tiles) {
    let sum = 0;
    tiles.forEach((v, i) => {
        if (!v) return;
        const goal = v - 1;
        sum += Math.abs(Math.floor(goal / size) - Math.floor(i / size)) + Math.abs((goal % size) - (i % size));
    });
    return sum;
}

export const isGoal = (size, tiles) => tiles.every((v, i) => v === (i === tiles.length - 1 ? 0 : i + 1));

// 問題の作成：混ぜて、解けない並びなら、数字のタイル2枚を入れ替えて解ける並びにする。ほぼ並んでいる問題は作り直す
export function generate(seed, difficulty) {
    const size = SIZES[difficulty];
    if (!size) throw new Error(`知らない難しさです: ${difficulty}`);
    const random = createRandom(seed);
    for (;;) {
        const tiles = shuffle(goalTiles(size), random);
        if (!isSolvable(size, tiles)) {
            // 数字のタイルを2枚入れ替えると、転倒数の偶奇が変わる（空きマスの位置は変わらない）
            const a = tiles.findIndex(v => v);
            const b = tiles.findIndex((v, i) => v && i > a);
            [tiles[a], tiles[b]] = [tiles[b], tiles[a]];
        }
        if (manhattan(size, tiles) >= MIN_DISTANCE[difficulty] && !isGoal(size, tiles)) return { size, tiles };
    }
}

// ---------- 状態 ----------

export const neighbors = (size, cell) => {
    const r = Math.floor(cell / size);
    const c = cell % size;
    const list = [];
    if (r > 0) list.push(cell - size);
    if (r < size - 1) list.push(cell + size);
    if (c > 0) list.push(cell - 1);
    if (c < size - 1) list.push(cell + 1);
    return list;
};

// 手を順に当てた後のタイルの並び（反則の手があれば null）
export function tilesAfter(puzzle, moves) {
    if (!validPuzzle(puzzle) || !Array.isArray(moves)) return null;
    const { size } = puzzle;
    const tiles = puzzle.tiles.slice();
    let blank = tiles.indexOf(0);
    for (const cell of moves) {
        if (!Number.isInteger(cell) || !neighbors(size, blank).includes(cell)) return null;
        tiles[blank] = tiles[cell];
        tiles[cell] = 0;
        blank = cell;
    }
    return tiles;
}

// 押したマスのタイルを動かすときの手（空きマスと同じ行か列になければ空）。空きマスに近いタイルから順に動かす
export function chainMoves(size, tiles, cell) {
    const blank = tiles.indexOf(0);
    if (!Number.isInteger(cell) || cell < 0 || cell >= tiles.length || cell === blank) return [];
    const br = Math.floor(blank / size);
    const bc = blank % size;
    const cr = Math.floor(cell / size);
    const cc = cell % size;
    if (br !== cr && bc !== cc) return [];
    const step = br === cr ? (cc > bc ? 1 : -1) : (cr > br ? size : -size);
    const moves = [];
    for (let at = blank + step; ; at += step) {
        moves.push(at);
        if (at === cell) break;
    }
    return moves;
}

// 矢印の向きに動かすタイルのマス（空きマスの、向きと逆側のとなり。盤の外なら -1）
export function cellForDirection(size, tiles, dir) {
    const vector = DIRECTIONS[dir];
    if (!vector) return -1;
    const blank = tiles.indexOf(0);
    const r = Math.floor(blank / size) - vector[0];
    const c = (blank % size) - vector[1];
    return r < 0 || c < 0 || r >= size || c >= size ? -1 : r * size + c;
}

// ---------- 手順の探索 ----------

// 距離の下限：マンハッタン距離 + 線の競合（同じ行・列に、目的地もその行・列にあるタイルが逆順に並ぶと、片方が1度よけるので +2）
function lowerBound(size, tiles) {
    let h = 0;
    for (let i = 0; i < tiles.length; i++) {
        const v = tiles[i];
        if (!v) continue;
        const goal = v - 1;
        h += Math.abs(Math.floor(goal / size) - Math.floor(i / size)) + Math.abs((goal % size) - (i % size));
    }
    for (let line = 0; line < size; line++) {
        for (const byRow of [true, false]) {
            const seq = [];
            for (let k = 0; k < size; k++) {
                const v = tiles[byRow ? line * size + k : k * size + line];
                if (!v) continue;
                const goal = v - 1;
                if ((byRow ? Math.floor(goal / size) : goal % size) === line) seq.push(byRow ? goal % size : Math.floor(goal / size));
            }
            if (seq.length > 1) h += 2 * (seq.length - longestIncreasing(seq));
        }
    }
    return h;
}

function longestIncreasing(seq) {
    const best = seq.map(() => 1);
    let max = 1;
    for (let i = 1; i < seq.length; i++) {
        for (let j = 0; j < i; j++) if (seq[j] < seq[i] && best[j] + 1 > best[i]) best[i] = best[j] + 1;
        max = Math.max(max, best[i]);
    }
    return max;
}

// 最短の手順（IDA*）。探したノードが maxNodes を超えたら null。並んでいれば []
export function optimalPath(size, start, maxNodes, weight = 1) {
    const tiles = start.slice();
    let blank = tiles.indexOf(0);
    const path = [];
    let nodes = 0;
    const FOUND = -1;
    const ABORT = -2;

    const search = (g, bound, previous) => {
        const h = lowerBound(size, tiles);
        const f = g + weight * h;
        if (f > bound + 1e-9) return f;
        if (h === 0) return FOUND;
        if (++nodes > maxNodes) return ABORT;
        let min = Infinity;
        const here = blank;
        for (const next of neighbors(size, here)) {
            if (next === previous) continue;
            tiles[here] = tiles[next];
            tiles[next] = 0;
            blank = next;
            path.push(next);
            const result = search(g + 1, bound, here);
            if (result === FOUND || result === ABORT) return result;
            path.pop();
            tiles[next] = tiles[here];
            tiles[here] = 0;
            blank = here;
            if (result < min) min = result;
        }
        return min;
    };

    let bound = weight * lowerBound(size, tiles);
    for (;;) {
        const result = search(0, bound, -1);
        if (result === FOUND) return path.slice();
        if (result === ABORT) return null;
        bound = result;
    }
}

// 段階解法の1段階：fixed のマスは動かさずに、tracked のタイル（1〜3枚）を、それぞれの目的地に置く最短の手順（幅優先）
function placeTiles(size, tiles, fixed, tracked) {
    const cells = size * size;
    const goals = tracked.map(v => v - 1);
    const start = [tiles.indexOf(0), ...tracked.map(v => tiles.indexOf(v))];
    const done = (s) => goals.every((g, i) => s[i + 1] === g);
    if (done(start)) return [];
    const encode = (s) => s.reduce((acc, p) => acc * cells + p, 0);
    const parent = new Map([[encode(start), null]]);
    let frontier = [start];
    while (frontier.length) {
        const next = [];
        for (const s of frontier) {
            for (const cell of neighbors(size, s[0])) {
                if (fixed.has(cell)) continue;
                const moved = s.slice();
                moved[0] = cell;
                for (let i = 0; i < tracked.length; i++) if (s[i + 1] === cell) moved[i + 1] = s[0];
                const key = encode(moved);
                if (parent.has(key)) continue;
                parent.set(key, { from: s, cell });
                if (done(moved)) {
                    const path = [];
                    for (let link = parent.get(key); link; link = parent.get(encode(link.from))) path.push(link.cell);
                    return path.reverse();
                }
                next.push(moved);
            }
        }
        frontier = next;
    }
    throw new Error('段階解法：並べられませんでした');
}

// 段階解法（最短ではない。どの並びからでも解ける）
export function stagedPath(size, start) {
    const tiles = start.slice();
    const fixed = new Set();
    const path = [];
    const place = (values) => {
        for (const cell of placeTiles(size, tiles, fixed, values)) {
            const blank = tiles.indexOf(0);
            tiles[blank] = tiles[cell];
            tiles[cell] = 0;
            path.push(cell);
        }
        values.forEach(v => fixed.add(v - 1));
    };
    for (let r = 0; r < size - 2; r++) {
        for (let c = 0; c < size - 2; c++) place([r * size + c + 1]);
        place([r * size + size - 1, r * size + size]);
    }
    for (let c = 0; c < size - 2; c++) place([(size - 2) * size + c + 1, (size - 1) * size + c + 1]);
    place([(size - 2) * size + size - 1, (size - 2) * size + size, (size - 1) * size + size - 1]);
    return path;
}

// 手順 { path, quality }。quality は 'optimal'（最短）・'near'（最短に近い。最短の 1.5 倍までの手数）・'staged'（段階解法）。解けない並びなら null
export function solveTiles(size, tiles) {
    if (!isSolvable(size, tiles)) return null;
    if (isGoal(size, tiles)) return { path: [], quality: 'optimal' };
    const [optimalLimit, nearLimit] = NODE_LIMIT[size] ?? [];
    const best = optimalLimit ? optimalPath(size, tiles, optimalLimit) : null;
    if (best) return { path: best, quality: 'optimal' };
    const near = nearLimit ? optimalPath(size, tiles, nearLimit, NEAR_WEIGHT) : null;
    return near ? { path: near, quality: 'near' } : { path: stagedPath(size, tiles), quality: 'staged' };
}

// ヒントのために、手順を覚えておく（手順の途中の盤ごとに、残りの手順を引けるようにする。ヒントを当て続けても、探すのは最初の1回だけ）
const cache = new Map();
const keyOf = (size, tiles) => `${size}:${tiles.join(',')}`;

export function pathFrom(size, tiles) {
    const key = keyOf(size, tiles);
    const hit = cache.get(key);
    if (hit) return hit;
    const solved = solveTiles(size, tiles);
    if (!solved) return null;
    if (cache.size > CACHE_LIMIT) cache.clear();
    const walk = tiles.slice();
    solved.path.forEach((cell, i) => {
        cache.set(keyOf(size, walk), { path: solved.path.slice(i), quality: solved.quality });
        const blank = walk.indexOf(0);
        walk[blank] = walk[cell];
        walk[cell] = 0;
    });
    return cache.get(key) ?? { path: [], quality: 'optimal' };
}
