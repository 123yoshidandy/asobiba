/**
 * 鏡と宝石のロジック（DOM に触れない）
 * size×size の盤。光は端の source から入り、まっすぐ進む。鏡で直角に曲がり、壁で止まる。宝石は通り抜ける
 * 問題：{ size, source: { cell, dir }, gems: [マス], walls: [マス], mirrors, splitters }。答えは入れない
 * 盤のマスの値：0 空き・1 ／・2 ＼・3 分かれる鏡の／・4 分かれる鏡の＼（分かれる鏡は、まっすぐ進む光と曲がる光に分ける）
 * 答えは「決まった枚数を全部使い、どの鏡にも光が当たり、全部の宝石を光が通る」置き方
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const SPECS = {
    easy: { size: 5, mirrors: 3, splitters: 0, gems: 3 },
    normal: { size: 6, mirrors: 4, splitters: 0, gems: 4 },
    hard: { size: 7, mirrors: 4, splitters: 1, gems: 5 }
};

// 向き：0 右・1 下・2 左・3 上
const STEP = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SLASH = [3, 2, 1, 0];
const BACK = [1, 0, 3, 2];
export const bounce = (value, dir) => (value === 1 || value === 3 ? SLASH[dir] : BACK[dir]);
export const isSplitter = (value) => value === 3 || value === 4;

export function move(size, cell, dir) {
    const x = (cell % size) + STEP[dir][0];
    const y = Math.floor(cell / size) + STEP[dir][1];
    return x < 0 || y < 0 || x >= size || y >= size ? -1 : y * size + x;
}

// 光をたどる。{ segments: [[マス|-1, マス, 向き]], lit: 光が通ったマス, order: 光が当たった鏡の順 }
export function trace(puzzle, cells) {
    const { size, source } = puzzle;
    const walls = new Set(puzzle.walls);
    const lit = new Set();
    const order = [];
    const segments = [];
    const seen = new Set();
    const queue = [[-1, source.cell, source.dir]];
    for (let i = 0; i < queue.length; i++) {
        const [from, cell, dir] = queue[i];
        segments.push([from, cell, dir]);
        if (cell < 0 || walls.has(cell) || seen.has(cell * 4 + dir)) continue;
        seen.add(cell * 4 + dir);
        lit.add(cell);
        const value = cells[cell] ?? 0;
        if (value && !order.includes(cell)) order.push(cell);
        if (!value || isSplitter(value)) queue.push([cell, move(size, cell, dir), dir]);
        if (value) {
            const next = bounce(value, dir);
            queue.push([cell, move(size, cell, next), next]);
        }
    }
    return { segments, lit, order };
}

/**
 * 答えを数える（limit まで）。光が当たったマスで「置かない・どの鏡を置く」を順に決めていく
 * 残りの光の道の数では通れない宝石があれば、そこで打ち切る。maxNodes を超えたら count は -1
 */
export function solveCells(puzzle, limit = 2, maxNodes = 4_000_000) {
    const { size, source, mirrors, splitters } = puzzle;
    const area = size * size;
    const walls = new Uint8Array(area);
    for (const w of puzzle.walls) walls[w] = 1;
    const gem = new Uint8Array(area);
    for (const g of puzzle.gems) gem[g] = 1;
    const decided = new Int8Array(area).fill(-1);
    const seen = new Uint8Array(area * 4);
    const hits = new Uint16Array(area);
    let count = 0;
    let solution = null;
    let nodes = 0;
    let unlit = puzzle.gems.length;

    // 行と列がどれも違う宝石の数は、それを通るのに要る直線の数の下限
    const needed = () => {
        let rows = 0;
        let columns = 0;
        let n = 0;
        for (const g of puzzle.gems) {
            if (hits[g]) continue;
            const row = 1 << Math.floor(g / size);
            const column = 1 << (g % size);
            if (rows & row || columns & column) continue;
            rows |= row;
            columns |= column;
            n++;
        }
        return n;
    };

    const walk = (rays, m, s) => {
        if (count >= limit || nodes > maxNodes) return;
        nodes++;
        if (!rays.length) {
            if (m || s || unlit) return;
            count++;
            solution ??= Array.from(decided, v => Math.max(0, v));
            return;
        }
        if (unlit && needed() > rays.length + m + s * 2) return;
        const [cell, dir] = rays[rays.length - 1];
        const rest = rays.slice(0, -1);
        if (cell < 0 || walls[cell] || seen[cell * 4 + dir]) return walk(rest, m, s);
        seen[cell * 4 + dir] = 1;
        if (!hits[cell]++ && gem[cell]) unlit--;
        const go = (value, left, split) => {
            const next = rest.slice();
            if (!value || value > 2) next.push([move(size, cell, dir), dir]);
            if (value) {
                const turned = bounce(value, dir);
                next.push([move(size, cell, turned), turned]);
            }
            walk(next, left, split);
        };
        if (decided[cell] >= 0) go(decided[cell], m, s);
        else {
            const options = [0];
            if (!gem[cell]) {
                if (m) options.push(1, 2);
                if (s) options.push(3, 4);
            }
            // 同じマスをもう一度通るまでに決めた内容は、変えない
            for (const value of options) {
                decided[cell] = value;
                go(value, value === 1 || value === 2 ? m - 1 : m, value > 2 ? s - 1 : s);
            }
            decided[cell] = -1;
        }
        if (!--hits[cell] && gem[cell]) unlit++;
        seen[cell * 4 + dir] = 0;
    };
    walk([[source.cell, source.dir]], mirrors, splitters);
    return { count: nodes > maxNodes && count < limit ? -1 : count, solution, nodes };
}

// ---- 作問（先に鏡を置く） ----

function randomSource(size, random) {
    const dir = randomInt(random, 4);
    const k = randomInt(random, size);
    const cell = [k * size, k, k * size + size - 1, (size - 1) * size + k][dir];
    return { cell, dir };
}

// 光の道の上に鏡を置いていく。置ききれなければ null
function layMirrors(size, source, spec, random) {
    const cells = new Array(size * size).fill(0);
    const kinds = shuffle([...Array(spec.mirrors).fill(0), ...Array(spec.splitters).fill(1)], random);
    const plain = new Set();
    for (const kind of kinds) {
        const { lit } = trace({ size, source, walls: [] }, cells);
        const open = [...lit].filter(i => !cells[i] && !plain.has(i));
        if (!open.length) return null;
        const at = open[randomInt(random, open.length)];
        cells[at] = 1 + randomInt(random, 2) + kind * 2;
    }
    const { order } = trace({ size, source, walls: [] }, cells);
    return order.length === kinds.length ? cells : null;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size, mirrors, splitters } = spec;
    const random = createRandom((seed ^ (size * 0x27d4eb2d)) >>> 0);
    let spare = null;
    for (let attempt = 0; attempt < 600; attempt++) {
        const source = randomSource(size, random);
        const cells = layMirrors(size, source, spec, random);
        if (!cells) continue;
        const { lit } = trace({ size, source, walls: [] }, cells);
        const path = shuffle([...lit].filter(i => !cells[i]), random);
        if (path.length < spec.gems + 1) continue;
        const free = shuffle(Array.from({ length: size * size }, (_, i) => i).filter(i => !lit.has(i)), random);
        const puzzle = { size, source, gems: path.slice(0, spec.gems), walls: free.splice(0, 1 + randomInt(random, 2)), mirrors, splitters };
        const spareGems = path.slice(spec.gems);
        // 答えが2つ以上あれば、宝石か壁を足して絞る
        let count = solveCells(puzzle, 2, 250_000).count;
        for (let add = 0; add < 5 && count > 1; add++) {
            if (add % 2 === 0 && spareGems.length) puzzle.gems.push(spareGems.pop());
            else if (free.length) puzzle.walls.push(free.pop());
            count = solveCells(puzzle, 2, 250_000).count;
        }
        if (count !== 1) continue;
        // 鏡を1枚も使わずに通る宝石ばかりにならないようにする
        const straight = trace(puzzle, new Array(size * size).fill(0)).lit;
        const result = { ...puzzle, gems: [...puzzle.gems].sort((a, b) => a - b), walls: [...puzzle.walls].sort((a, b) => a - b) };
        if (puzzle.gems.filter(g => !straight.has(g)).length >= 2) return result;
        spare ??= result;
    }
    if (spare) return spare;
    return generate((seed + 7919) >>> 0, difficulty);
}
