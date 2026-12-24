/**
 * 数字の道のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { size, givens }   givens はマスごとの最初の数字（0 は空き）。1 と最後の数（size*size）は必ず入っている
 * 状態  { values, notes }  values は最初の数字も含むマスごとの数字。notes はマスごとのメモの数の並び
 * 入力  { type: 'set' | 'note', cell, value }
 *
 * 決まり：1 から最後の数まで、縦・横・斜めのとなりへ順につなぐ
 * 解く理屈（level）：1＝前後の数字からの歩数で置ける場所をしぼる、2＝道が1歩ずつつながる場所だけを残す
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 5, level: 1, keep: 0.5 },
    normal: { size: 6, level: 2, keep: 0.32 },
    hard: { size: 7, level: 2, keep: 0 }
};

export const distance = (size, a, b) => Math.max(Math.abs((a % size) - (b % size)), Math.abs(Math.floor(a / size) - Math.floor(b / size)));

const neighborCache = new Map();
export function neighbors(size) {
    if (!neighborCache.has(size)) {
        const n = size * size;
        neighborCache.set(size, Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, d) => d).filter(d => distance(size, c, d) === 1)));
    }
    return neighborCache.get(size);
}

// まだ置いていない数ごとの、置けるマス。矛盾していれば null
function analyze(size, grid, level) {
    const n = size * size;
    const near = neighbors(size);
    const pos = new Array(n + 1).fill(-1);
    for (let c = 0; c < n; c++) {
        if (!grid[c]) continue;
        if (pos[grid[c]] >= 0) return null;
        pos[grid[c]] = c;
    }
    const below = new Array(n + 1).fill(0);
    const above = new Array(n + 1).fill(0);
    for (let k = 1, last = 0; k <= n; k++) { below[k] = last; if (pos[k] >= 0) last = k; }
    for (let k = n, last = 0; k >= 1; k--) { above[k] = last; if (pos[k] >= 0) last = k; }
    const cand = Array.from({ length: n + 1 }, () => null);
    const missing = [];
    for (let k = 1; k <= n; k++) {
        if (pos[k] >= 0) continue;
        missing.push(k);
        const a = below[k];
        const b = above[k];
        const list = [];
        for (let c = 0; c < n; c++) {
            if (grid[c] || (a && distance(size, c, pos[a]) > k - a) || (b && distance(size, c, pos[b]) > b - k)) continue;
            list.push(c);
        }
        cand[k] = list;
    }
    if (level >= 2) {
        const mask = new Uint8Array(n);
        let changed = true;
        const link = (k, j) => {
            if (j < 1 || j > n) return;
            mask.fill(0);
            for (const c of pos[j] >= 0 ? [pos[j]] : cand[j]) for (const d of near[c]) mask[d] = 1;
            const next = cand[k].filter(c => mask[c]);
            if (next.length !== cand[k].length) { cand[k] = next; changed = true; }
        };
        const taken = new Int16Array(n);
        while (changed) {
            changed = false;
            for (const k of missing) link(k, k - 1);
            for (let i = missing.length - 1; i >= 0; i--) link(missing[i], missing[i] + 1);
            // 置き場所が1つに決まった数のマスは、ほかの数から外す
            taken.fill(0);
            for (const k of missing) if (cand[k].length === 1) taken[cand[k][0]] = k;
            for (const k of missing) {
                if (cand[k].length < 2) continue;
                const next = cand[k].filter(c => !taken[c]);
                if (next.length !== cand[k].length) { cand[k] = next; changed = true; }
            }
        }
    }
    const options = new Array(n).fill(0);
    const only = new Array(n).fill(0);
    for (const k of missing) {
        if (!cand[k].length) return null;
        for (const c of cand[k]) { options[c]++; only[c] = k; }
    }
    if (grid.some((v, c) => !v && !options[c])) return null;
    return { cand, missing, options, only, pos, below, above };
}

// 理屈で決まる数（{ cell, value, rule }）の一覧
function singles(info) {
    const list = [];
    for (const k of info.missing) if (info.cand[k].length === 1) list.push({ rule: 'number', cell: info.cand[k][0], value: k });
    info.options.forEach((count, cell) => { if (count === 1) list.push({ rule: 'cell', cell, value: info.only[cell] }); });
    return list;
}

export function nextDeduction(size, grid, level = 2) {
    for (let l = 1; l <= level; l++) {
        const info = analyze(size, grid, l);
        if (!info) return null;
        const found = singles(info)[0];
        if (found) {
            const k = found.value;
            const from = [info.below[k], info.above[k]].filter(Boolean);
            return { ...found, level: l, below: info.below[k], above: info.above[k], from: from.map(v => info.pos[v]) };
        }
    }
    return null;
}

// 理屈だけで解き進めた盤。矛盾すれば null
export function propagate(size, values, level = 2) {
    const grid = values.slice();
    for (;;) {
        const info = analyze(size, grid, level);
        if (!info) return null;
        const found = singles(info);
        if (!found.length) return grid;
        const used = new Set();
        for (const { cell, value } of found) {
            if (used.has(value)) { if (grid[cell] !== value) return null; continue; }
            if (grid[cell]) { if (grid[cell] !== value) return null; continue; }
            grid[cell] = value;
            used.add(value);
        }
    }
}

// 決まりを破っているマス：同じ数があるか、数の差より離れて置いてある
export function violations(size, values) {
    const bad = new Set();
    let reason = '';
    for (let a = 0; a < values.length; a++) {
        if (!values[a]) continue;
        for (let b = a + 1; b < values.length; b++) {
            if (!values[b]) continue;
            const gap = Math.abs(values[a] - values[b]);
            if (gap && distance(size, a, b) <= gap) continue;
            bad.add(a);
            bad.add(b);
            reason ||= gap === 0 ? `${values[a]} が2つあります` : `${Math.min(values[a], values[b])} と ${Math.max(values[a], values[b])} が離れすぎています`;
        }
    }
    return { cells: [...bad].sort((a, b) => a - b), reason };
}

export function countSolutions(puzzle, limit = 2) {
    const { size, givens } = puzzle;
    let count = 0;
    let solution = null;
    let nodes = 0;
    const search = (start) => {
        if (++nodes > 20000) return;
        const grid = propagate(size, start, 2);
        if (!grid || violations(size, grid).cells.length) return;
        if (grid.every(Boolean)) {
            count++;
            solution ??= grid;
            return;
        }
        const info = analyze(size, grid, 2);
        const k = info.missing.reduce((best, v) => (info.cand[v].length < info.cand[best].length ? v : best));
        for (const cell of info.cand[k]) {
            if (count >= limit) return;
            const next = grid.slice();
            next[cell] = k;
            search(next);
        }
    };
    search(givens);
    return { count, solution };
}

// 全部のマスを通る道を作る：折り返しの道から、端のとなりへつなぎ替える操作を繰り返す
function randomPath(size, random) {
    const n = size * size;
    const near = neighbors(size);
    const path = Array.from({ length: n }, (_, i) => {
        const y = Math.floor(i / size);
        return y * size + (y % 2 ? size - 1 - (i % size) : i % size);
    });
    const at = new Array(n);
    path.forEach((c, i) => { at[c] = i; });
    for (let step = 0; step < n * 30; step++) {
        if (random() < 0.5) {
            path.reverse();
            path.forEach((c, i) => { at[c] = i; });
        }
        const around = near[path[0]];
        const end = at[around[randomInt(random, around.length)]];
        if (end < 2) continue;
        for (let i = 0, j = end - 1; i < j; i++, j--) {
            [path[i], path[j]] = [path[j], path[i]];
            at[path[i]] = i;
            at[path[j]] = j;
        }
    }
    return path;
}

export function generate(seed, difficulty) {
    const { size, level, keep } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const n = size * size;
    const givens = new Array(n).fill(0);
    randomPath(size, random).forEach((cell, i) => { givens[cell] = i + 1; });
    const removed = [];
    for (const cell of shuffle(givens.map((_, i) => i), random)) {
        const value = givens[cell];
        if (value === 1 || value === n) continue;
        givens[cell] = 0;
        const solved = propagate(size, givens, level);
        if (solved && solved.every(Boolean)) removed.push([cell, value]);
        else givens[cell] = value;
    }
    const short = Math.ceil(n * keep) - (n - removed.length);
    for (const [cell, value] of shuffle(removed, random).slice(0, Math.max(0, short))) givens[cell] = value;
    return { size, givens };
}
