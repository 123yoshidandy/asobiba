/**
 * ブラックボックスのロジック（DOM に触れない）
 * 盤は size×size。端の番号は、上の列 0〜、右の行 size〜、下の列 2size〜、左の行 3size〜
 * 光線の結果：-1 吸収（玉に当たる）・-2 反射（入った端に戻る）・それ以外は出た端の番号
 * 問題：{ size, balls, ends: [端ごとの結果] }。玉の場所は入れない（全部の端の結果に合う置き方は1つだけ）
 */

import { createRandom } from '../../random.js';

export const HIT = -1;
export const BACK = -2;
export const SPECS = { easy: { size: 8, balls: 3 }, normal: { size: 8, balls: 4 }, hard: { size: 8, balls: 5 } };
export const UNKNOWN = 0;
export const BALL = 1;
export const EMPTY = 2;

// 端 port の、盤のすぐ外の場所と、入る向き [行, 列, 行の増分, 列の増分]
export function entryOf(size, port) {
    const side = Math.floor(port / size);
    const i = port % size;
    return [[-1, i, 1, 0], [i, size, 0, -1], [size, i, -1, 0], [i, -1, 0, 1]][side];
}

function portAt(size, r, c) {
    if (r < 0) return c;
    if (c >= size) return size + r;
    if (r >= size) return 2 * size + c;
    return 3 * size + r;
}

/**
 * 光線を進める。cellAt(番号) が BALL・EMPTY・UNKNOWN を返す
 * 決まっていないマスを見たら { need: 番号 }、たどり切れたら { result }
 */
export function trace(size, port, cellAt) {
    let [r, c, dr, dc] = entryOf(size, port);
    let need = -1;
    const has = (y, x) => {
        if (y < 0 || x < 0 || y >= size || x >= size) return false;
        const value = cellAt(y * size + x);
        if (value === UNKNOWN && need < 0) need = y * size + x;
        return value === BALL;
    };
    for (let step = 0; step < size * size * 4; step++) {
        const ahead = has(r + dr, c + dc);
        if (need >= 0) return { need };
        if (ahead) return { result: HIT };
        const left = has(r + dr - dc, c + dc + dr);    // 進む向きの左前
        const right = has(r + dr + dc, c + dc - dr);   // 右前
        if (need >= 0) return { need };
        const outside = r < 0 || c < 0 || r >= size || c >= size;
        if (left || right) {
            if (outside) return { result: BACK };
            if (left && right) [dr, dc] = [-dr, -dc];
            else if (left) [dr, dc] = [dc, -dr];       // 右へ曲がる
            else [dr, dc] = [-dc, dr];                 // 左へ曲がる
            continue;
        }
        r += dr;
        c += dc;
        if (r < 0 || c < 0 || r >= size || c >= size) {
            const out = portAt(size, r, c);
            return { result: out === port ? BACK : out };
        }
    }
    return { result: BACK };
}

export function endsOf(size, ballCells) {
    const set = new Set(ballCells);
    return Array.from({ length: size * 4 }, (_, port) => trace(size, port, i => (set.has(i) ? BALL : EMPTY)).result);
}

/**
 * ports の結果に合う置き方を順に visit(玉のマスの配列, 決まっていないマス) に渡す
 * visit が false を返すか、節が limit を超えたら打ち切る。全部調べ切れたら true
 */
export function search(size, balls, ends, ports, visit, limit = 200000) {
    const cells = Array(size * size).fill(UNKNOWN);
    let placed = 0;
    let open = size * size;
    let nodes = 0;
    const at = (i) => (cells[i] === UNKNOWN && placed === balls ? EMPTY : cells[i]);
    const walk = () => {
        if (++nodes > limit) return false;
        let branch = -1;
        for (const port of ports) {
            const { need, result } = trace(size, port, at);
            if (need !== undefined) {
                if (branch < 0) branch = need;
            } else if (result !== ends[port]) return true;
        }
        if (placed + (placed === balls ? 0 : open) < balls) return true;
        if (branch < 0) {
            const free = placed === balls ? [] : cells.map((v, i) => (v === UNKNOWN ? i : -1)).filter(i => i >= 0);
            return visit(cells.map((v, i) => (v === BALL ? i : -1)).filter(i => i >= 0), free, balls - placed) !== false;
        }
        open--;
        for (const value of [BALL, EMPTY]) {
            cells[branch] = value;
            if (value === BALL) placed++;
            const go = walk();
            if (value === BALL) placed--;
            cells[branch] = UNKNOWN;
            if (!go) {
                open++;
                return false;
            }
        }
        open++;
        return true;
    };
    return walk();
}

const choose = (n, k) => {
    let result = 1;
    for (let i = 0; i < k; i++) result = result * (n - i) / (i + 1);
    return Math.round(result);
};

// 全部の端の結果に合う置き方の数（limit まで）と、1つ目
export function countSolutions({ size, balls, ends }, limit = 2) {
    let count = 0;
    let solution = null;
    const complete = search(size, balls, ends, ends.map((_, i) => i), (found, free, rest) => {
        const ways = rest === 0 ? 1 : free.length >= rest ? choose(free.length, rest) : 0;
        if (ways && !solution) solution = [...found, ...free.slice(0, rest)].sort((a, b) => a - b);
        count += ways;
        return count < limit;
    });
    return { count: Math.min(count, limit), solution, complete };
}

export function generate(seed, difficulty = 'normal') {
    const { size, balls } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed >>> 0);
    for (;;) {
        const cells = Array.from({ length: size * size }, (_, i) => i);
        for (let i = 0; i < balls; i++) {
            const j = i + Math.floor(random() * (cells.length - i));
            [cells[i], cells[j]] = [cells[j], cells[i]];
        }
        const ends = endsOf(size, cells.slice(0, balls));
        const puzzle = { size, balls, ends };
        const { count, complete } = countSolutions(puzzle, 2);
        if (complete && count === 1) return puzzle;
    }
}
