/**
 * 騎士の散歩のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { width, height, holes, givens }   holes は盤にないマス。givens はマスごとの最初の数字（0 は空き）。1 と最後の数は必ず入っている
 * 状態  { values, notes }  values は最初の数字も含むマスごとの数字。notes はマスごとのメモの数の並び
 * 入力  { type: 'set' | 'note', cell, value }
 *
 * 決まり：1 から最後の数まで、騎士の動き（縦に2・横に1、または横に2・縦に1）で順につなぐ
 * 解く手（level）：1＝前後の数字からの手数と市松の色、2＝1手ずつつながる場所だけを残す、3＝仮に置いて矛盾を見る
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

// shapes は盤の形（. がマス、# がない所）
export const SPECS = {
    easy: {
        level: 1,
        keep: 0.45,
        shapes: [
            ['.....', '.....', '.....', '.....', '.....'],
            ['.....', '.....', '..#..', '.....', '.....'],
            ['#...#', '.....', '.....', '.....', '.....', '#...#']
        ]
    },
    normal: { level: 2, keep: 0.22, shapes: [Array(6).fill('......')] },
    hard: { level: 3, keep: 0, shapes: [Array(7).fill('.......')] }
};

const cache = new Map();
// 盤の形ごとの、騎士のとなりと、マスからマスまでの手数
export function geometry(puzzle) {
    const { width, height, holes } = puzzle;
    const key = `${width}x${height}:${holes.join(',')}`;
    if (!cache.has(key)) {
        const size = width * height;
        const hole = new Set(holes);
        const cells = Array.from({ length: size }, (_, i) => i).filter(i => !hole.has(i));
        const near = Array.from({ length: size }, () => []);
        for (const c of cells) {
            for (const [dx, dy] of [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]]) {
                const x = c % width + dx;
                const y = Math.floor(c / width) + dy;
                if (x >= 0 && y >= 0 && x < width && y < height && !hole.has(y * width + x)) near[c].push(y * width + x);
            }
        }
        const dist = Array.from({ length: size }, () => new Array(size).fill(999));
        for (const from of cells) {
            const d = dist[from];
            d[from] = 0;
            const queue = [from];
            for (const c of queue) {
                for (const next of near[c]) {
                    if (d[next] !== 999) continue;
                    d[next] = d[c] + 1;
                    queue.push(next);
                }
            }
        }
        if (cache.size > 20) cache.clear();
        cache.set(key, { cells, near, dist, hole, count: cells.length });
    }
    return cache.get(key);
}

export const dark = (puzzle, c) => (c % puzzle.width + Math.floor(c / puzzle.width)) % 2;
export const isMove = (puzzle, a, b) => geometry(puzzle).near[a].includes(b);
// a から b へ、ちょうど gap 手で届くかもしれないか（1手ごとに市松の色が変わる）
const reach = (dist, a, b, gap) => dist[a][b] <= gap && (gap - dist[a][b]) % 2 === 0;

// まだ置いていない数ごとの置けるマス。矛盾していれば null
function candidates(puzzle, grid) {
    const geo = geometry(puzzle);
    const { cells, dist, count: n } = geo;
    const pos = new Array(n + 1).fill(-1);
    for (const c of cells) {
        if (!grid[c]) continue;
        if (pos[grid[c]] >= 0) return null;
        pos[grid[c]] = c;
    }
    const below = new Array(n + 1).fill(0);
    const above = new Array(n + 1).fill(0);
    for (let k = 1, last = 0; k <= n; k++) { below[k] = last; if (pos[k] >= 0) last = k; }
    for (let k = n, last = 0; k >= 1; k--) { above[k] = last; if (pos[k] >= 0) last = k; }
    const cand = new Array(n + 1).fill(null);
    const missing = [];
    for (let k = 1; k <= n; k++) {
        if (pos[k] >= 0) continue;
        missing.push(k);
        const a = below[k];
        const b = above[k];
        cand[k] = cells.filter(c => !grid[c] && (!a || reach(dist, pos[a], c, k - a)) && (!b || reach(dist, pos[b], c, b - k)));
    }
    return { geo, pos, below, above, cand, missing };
}

// 置き場所が1つの数・入る数が1つのマス
function singles(info, grid) {
    const options = new Map();
    const list = [];
    for (const k of info.missing) {
        if (!info.cand[k].length) return null;
        if (info.cand[k].length === 1) list.push({ rule: 'number', cell: info.cand[k][0], value: k });
        for (const c of info.cand[k]) {
            const o = options.get(c);
            if (o) o.count++;
            else options.set(c, { count: 1, value: k });
        }
    }
    for (const c of info.geo.cells) {
        if (grid[c]) continue;
        const o = options.get(c);
        if (!o) return null;
        if (o.count === 1) list.push({ rule: 'cell', cell: c, value: o.value });
    }
    return list;
}

// 前後の数の置き場所につながらない候補を外す
function linkAll(info) {
    const { geo: { near, count: n }, pos, cand, missing } = info;
    const mask = new Uint8Array(near.length);
    const taken = new Uint8Array(near.length);
    let changed = true;
    const link = (k, j) => {
        if (j < 1 || j > n) return;
        mask.fill(0);
        for (const c of pos[j] >= 0 ? [pos[j]] : cand[j]) for (const d of near[c]) mask[d] = 1;
        const next = cand[k].filter(c => mask[c]);
        if (next.length !== cand[k].length) { cand[k] = next; changed = true; }
    };
    while (changed) {
        changed = false;
        for (const k of missing) link(k, k - 1);
        for (let i = missing.length - 1; i >= 0; i--) link(missing[i], missing[i] + 1);
        taken.fill(0);
        for (const k of missing) if (cand[k].length === 1) taken[cand[k][0]] = 1;
        for (const k of missing) {
            if (cand[k].length < 2) continue;
            const next = cand[k].filter(c => !taken[c]);
            if (next.length !== cand[k].length) { cand[k] = next; changed = true; }
        }
    }
}

// 1回分の決まる数。矛盾していれば null、手がなければ []
function step(puzzle, grid, level) {
    const info = candidates(puzzle, grid);
    if (!info) return null;
    let found = singles(info, grid);
    if (!found) return null;
    if (!found.length && level >= 2) {
        linkAll(info);
        found = singles(info, grid);
    }
    return found && { found, info };
}

// 理屈だけで解き進めた盤。矛盾すれば null
function fill(puzzle, values, level) {
    const grid = values.slice();
    for (;;) {
        const result = step(puzzle, grid, level);
        if (!result) return null;
        if (!result.found.length) return grid;
        const used = new Set();
        for (const { cell, value } of result.found) {
            if (grid[cell] || used.has(value)) {
                if (grid[cell] !== value) return null;
                continue;
            }
            grid[cell] = value;
            used.add(value);
        }
    }
}

// 仮に置いて矛盾する所を外すと1つに決まる数を1つ返す
function trial(puzzle, grid) {
    const info = candidates(puzzle, grid);
    if (!info) return null;
    linkAll(info);
    const order = info.missing.filter(k => info.cand[k].length > 1 && info.cand[k].length <= 4).sort((a, b) => info.cand[a].length - info.cand[b].length);
    for (const value of order) {
        const rest = info.cand[value].filter((cell) => {
            const next = grid.slice();
            next[cell] = value;
            return fill(puzzle, next, 2) !== null;
        });
        if (rest.length === 1) return { cell: rest[0], value };
    }
    return null;
}

export function propagate(puzzle, values = null, level = 3) {
    let grid = (values ?? puzzle.givens).slice();
    for (;;) {
        grid = fill(puzzle, grid, level);
        if (!grid || level < 3 || geometry(puzzle).cells.every(c => grid[c])) return grid;
        const found = trial(puzzle, grid);
        if (!found) return grid;
        grid[found.cell] = found.value;
    }
}

export function nextDeduction(puzzle, grid) {
    for (let level = 1; level <= 2; level++) {
        const result = step(puzzle, grid, level);
        if (!result) return null;
        const found = result.found[0];
        if (found) {
            const { below, above, pos } = result.info;
            const around = [below[found.value], above[found.value]].filter(Boolean);
            return { ...found, level, below: below[found.value], above: above[found.value], from: around.map(v => pos[v]) };
        }
    }
    const found = trial(puzzle, grid);
    return found && { ...found, level: 3, rule: 'trial', from: [] };
}

// 決まりを破っているマス：同じ数があるか、手数が合わない2つ
export function violations(puzzle, values) {
    const { cells, dist } = geometry(puzzle);
    const bad = new Set();
    let reason = '';
    for (let i = 0; i < cells.length; i++) {
        const a = cells[i];
        if (!values[a]) continue;
        for (let j = i + 1; j < cells.length; j++) {
            const b = cells[j];
            if (!values[b]) continue;
            const gap = Math.abs(values[a] - values[b]);
            if (gap && reach(dist, a, b, gap)) continue;
            bad.add(a);
            bad.add(b);
            const [low, high] = [Math.min(values[a], values[b]), Math.max(values[a], values[b])];
            reason ||= gap === 0 ? `${low} が2つあります` : `${low} から ${high} へは、${gap} 手では行けません`;
        }
    }
    return { cells: [...bad].sort((x, y) => x - y), reason };
}

export function countSolutions(puzzle, limit = 2) {
    const { cells } = geometry(puzzle);
    let count = 0;
    let solution = null;
    let nodes = 0;
    const search = (start) => {
        if (count >= limit || ++nodes > 20000) return;
        const grid = fill(puzzle, start, 2);
        if (!grid || violations(puzzle, grid).cells.length) return;
        if (cells.every(c => grid[c])) {
            count++;
            solution ??= grid;
            return;
        }
        const info = candidates(puzzle, grid);
        const k = info.missing.reduce((best, v) => (info.cand[v].length < info.cand[best].length ? v : best));
        for (const cell of info.cand[k]) {
            const next = grid.slice();
            next[cell] = k;
            search(next);
        }
    };
    search(puzzle.givens);
    return { count, solution };
}

// 全部のマスを回る道を、行き先の少ないマスから進むやり方（同じ少なさはくじ）で作る。打ち切りは節の数
export function randomTour(puzzle, random, maxNodes = 4000) {
    const { cells, near } = geometry(puzzle);
    const used = new Uint8Array(puzzle.width * puzzle.height);
    const path = [];
    let nodes = 0;
    const free = (c) => near[c].reduce((n, d) => n + (used[d] ? 0 : 1), 0);
    const walk = (c) => {
        used[c] = 1;
        path.push(c);
        if (path.length === cells.length) return true;
        if (++nodes <= maxNodes) {
            const next = near[c].filter(d => !used[d]).map(d => [d, free(d) + random()]).sort((a, b) => a[1] - b[1]);
            for (const [d] of next) if (walk(d)) return true;
        }
        used[c] = 0;
        path.pop();
        return false;
    };
    return walk(cells[randomInt(random, cells.length)]) ? path : null;
}

export function generate(seed, difficulty) {
    const { level, keep, shapes } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    for (;;) {
        const shape = shapes[randomInt(random, shapes.length)];
        const width = shape[0].length;
        const height = shape.length;
        const holes = [...shape.join('')].map((ch, i) => (ch === '#' ? i : -1)).filter(i => i >= 0);
        const givens = new Array(width * height).fill(0);
        const puzzle = { width, height, holes, givens };
        const path = randomTour(puzzle, random);
        if (!path) continue;
        path.forEach((cell, i) => { givens[cell] = i + 1; });
        const n = path.length;
        const solved = () => {
            const grid = propagate(puzzle, null, level);
            return grid !== null && path.every(c => grid[c]);
        };
        const removed = [];
        for (const cell of shuffle(path, random)) {
            const value = givens[cell];
            if (value === 1 || value === n) continue;
            givens[cell] = 0;
            if (solved()) removed.push([cell, value]);
            else givens[cell] = value;
        }
        const short = Math.ceil(n * keep) - (n - removed.length);
        for (const [cell, value] of shuffle(removed, random).slice(0, Math.max(0, short))) givens[cell] = value;
        return puzzle;
    }
}
