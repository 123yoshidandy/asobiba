/**
 * どうくつ見通し（Cave／Corral）のロジック（DOM に触れない）
 *   問題  { width, height, numbers: [数字か 0, …] } 数字のマスは洞窟で、縦横に見通せる洞窟のマス（自分も数える）の数
 *   状態  { cells: [0 何もなし | 1 岩 | 2 ・（洞窟）, …] }
 * 盤を岩と洞窟に分ける。洞窟はひとつながりで、岩はどのかたまりも盤の端につながる
 * 解き方の中の盤（grid）は -1 未定・0 洞窟・1 岩
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const EMPTY = 0;
export const WALL = 1;
export const DOT = 2;
export const UNKNOWN = -1;
export const OPEN = 0;
export const ROCK = 1;

// level：使ってよい理屈（1 数字だけ・2 つながりも・3 仮に置いて確かめるのも）
export const SPECS = {
    easy: { width: 5, height: 5, level: 1, rocks: 9 },
    normal: { width: 7, height: 7, level: 2, rocks: 20 },
    hard: { width: 8, height: 8, level: 3, rocks: 26 }
};

export function validPuzzle(puzzle) {
    const { width, height, numbers } = puzzle ?? {};
    const size = (n) => Number.isInteger(n) && n >= 2 && n <= 10;
    return size(width) && size(height) && Array.isArray(numbers) && numbers.length === width * height
        && numbers.every(n => Number.isInteger(n) && n >= 0 && n < width + height);
}

// 盤の形ごとの、となりと、4方向に並ぶマス
const shapes = new Map();
export function shapeOf(width, height) {
    const key = `${width}x${height}`;
    if (!shapes.has(key)) {
        const rays = [];
        const neighbors = [];
        const border = [];
        for (let i = 0; i < width * height; i++) {
            const x = i % width;
            const y = Math.floor(i / width);
            rays.push([[0, -1], [1, 0], [0, 1], [-1, 0]].map(([dx, dy]) => {
                const list = [];
                for (let k = 1; ; k++) {
                    const cx = x + dx * k;
                    const cy = y + dy * k;
                    if (cx < 0 || cy < 0 || cx >= width || cy >= height) return list;
                    list.push(cy * width + cx);
                }
            }));
            neighbors.push(rays[i].filter(r => r.length).map(r => r[0]));
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) border.push(i);
        }
        shapes.set(key, { rays, neighbors, border });
    }
    return shapes.get(key);
}

export const gridOf = (puzzle) => puzzle.numbers.map(n => (n ? OPEN : UNKNOWN));

// 数字のマスから、今わかっている洞窟だけを数えた数（known）と、岩でないマスを全部数えた数（max）
export function sight(puzzle, grid, cell) {
    const { rays } = shapeOf(puzzle.width, puzzle.height);
    const run = rays[cell].map(ray => {
        let n = 0;
        while (n < ray.length && grid[ray[n]] === OPEN) n++;
        return n;
    });
    const reach = rays[cell].map((ray, d) => {
        let n = run[d];
        while (n < ray.length && grid[ray[n]] !== ROCK) n++;
        return n;
    });
    return { run, reach, known: 1 + run.reduce((a, b) => a + b, 0), max: 1 + reach.reduce((a, b) => a + b, 0) };
}

// starts から、pass を満たすマスをたどる
function flood(neighbors, starts, pass, skip = -1) {
    const seen = new Uint8Array(neighbors.length);
    const stack = [];
    for (const s of starts) {
        if (s !== skip && pass(s) && !seen[s]) {
            seen[s] = 1;
            stack.push(s);
        }
    }
    while (stack.length) {
        for (const next of neighbors[stack.pop()]) {
            if (!seen[next] && next !== skip && pass(next)) {
                seen[next] = 1;
                stack.push(next);
            }
        }
    }
    return seen;
}

/*
 * 理屈は、決まるマスを emit(cells, value, rule, why) で知らせる。emit が true を返したら、そこで止める
 * 食い違いを見つけたら false を返す
 */

// 数字の理屈
function clueRules(puzzle, grid, emit) {
    const { rays } = shapeOf(puzzle.width, puzzle.height);
    for (let c = 0; c < grid.length; c++) {
        const v = puzzle.numbers[c];
        if (!v) continue;
        const { run, reach, known, max } = sight(puzzle, grid, c);
        if (known > v || max < v) return false;
        for (let d = 0; d < 4; d++) {
            const ray = rays[c][d];
            const next = ray[run[d]];
            if (next !== undefined && grid[next] === UNKNOWN) {
                let gain = 1;
                for (let j = run[d] + 1; j < ray.length && grid[ray[j]] === OPEN; j++) gain++;
                if (known + gain > v && emit([next], ROCK, known === v ? 'full' : 'over', c)) return true;
            }
            const need = v - (max - reach[d]);
            if (need > run[d]) {
                const cells = ray.slice(0, need).filter(i => grid[i] === UNKNOWN);
                if (cells.length && emit(cells, OPEN, 'need', c)) return true;
            }
        }
    }
    return true;
}

// つながりの理屈。forced が false なら、食い違いと、届かないマスだけを調べる
function linkRules(puzzle, grid, emit, forced = true) {
    const { neighbors, border } = shapeOf(puzzle.width, puzzle.height);
    const notRock = (i) => grid[i] !== ROCK;
    const notOpen = (i) => grid[i] !== OPEN;
    const opens = [];
    const rocks = [];
    for (let i = 0; i < grid.length; i++) {
        if (grid[i] === OPEN) opens.push(i);
        else if (grid[i] === ROCK) rocks.push(i);
    }
    // 洞窟はひとつながり
    if (opens.length) {
        const seen = flood(neighbors, [opens[0]], notRock);
        if (opens.some(i => !seen[i])) return false;
        for (let i = 0; i < grid.length; i++) {
            if (grid[i] === UNKNOWN && !seen[i] && emit([i], ROCK, 'apart', opens[0])) return true;
        }
    }
    // 岩は端につながる
    const out = flood(neighbors, border, notOpen);
    if (rocks.some(i => !out[i])) return false;
    for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && !out[i] && emit([i], OPEN, 'inside', null)) return true;
    }
    if (!forced) return true;
    for (let u = 0; u < grid.length; u++) {
        if (grid[u] !== UNKNOWN) continue;
        if (opens.length > 1) {
            const seen = flood(neighbors, [opens[0]], notRock, u);
            const lost = opens.find(i => !seen[i]);
            if (lost !== undefined && emit([u], OPEN, 'bridge', lost)) return true;
        }
        if (rocks.length) {
            const seen = flood(neighbors, border, notOpen, u);
            const lost = rocks.find(i => !seen[i]);
            if (lost !== undefined && emit([u], ROCK, 'escape', lost)) return true;
        }
    }
    return true;
}

// 仮に置かずに決まる所を、決まらなくなるまで埋める（grid を書き換える）。食い違えば false
function spread(puzzle, grid, level, forced = level >= 2) {
    let changed = true;
    const fill = (cells, value) => {
        for (const i of cells) {
            if (grid[i] === UNKNOWN) {
                grid[i] = value;
                changed = true;
            } else if (grid[i] !== value) return false;
        }
        return false;
    };
    while (changed) {
        changed = false;
        if (!clueRules(puzzle, grid, fill)) return false;
        if (!changed && level >= 2 && !linkRules(puzzle, grid, fill, forced)) return false;
    }
    // 埋まりきったら、数字だけの理屈でも、つながりを確かめる
    return grid.includes(UNKNOWN) || linkRules(puzzle, grid, () => false, false);
}

// 仮に置くと食い違うマスを1つ探す（なければ null）
function trialStep(puzzle, grid) {
    for (let cell = 0; cell < grid.length; cell++) {
        if (grid[cell] !== UNKNOWN) continue;
        for (const value of [ROCK, OPEN]) {
            const copy = grid.slice();
            copy[cell] = value;
            // 仮の先では、切れ目の理屈は使わない（速さのため）
            if (!spread(puzzle, copy, 2, false)) return { cells: [cell], value: 1 - value, rule: 'trial', why: null };
        }
    }
    return null;
}

/**
 * 理屈で解けるところまで解く。{ grid, solved, bad, trials }（trials は仮に置いた回数）
 */
export function solveGrid(puzzle, level = 3, start = gridOf(puzzle)) {
    const grid = start.slice();
    let trials = 0;
    for (;;) {
        if (!spread(puzzle, grid, level)) return { grid, solved: false, bad: true, trials };
        if (!grid.includes(UNKNOWN)) return { grid, solved: true, bad: false, trials };
        if (level < 3) return { grid, solved: false, bad: false, trials };
        const step = trialStep(puzzle, grid);
        if (!step) return { grid, solved: false, bad: false, trials };
        grid[step.cells[0]] = step.value;
        trials++;
    }
}

// 次に決まるマスを1つ分（やさしい理屈から順に）。{ cells, value, rule, why } か null
export function deduce(puzzle, grid) {
    let found = null;
    const take = (cells, value, rule, why) => {
        const open = cells.filter(i => grid[i] === UNKNOWN);
        if (!open.length) return false;
        found = { cells: open, value, rule, why };
        return true;
    };
    if (!clueRules(puzzle, grid, take)) return null;
    if (!found && !linkRules(puzzle, grid, take)) return null;
    return found ?? trialStep(puzzle, grid);
}

// 解の数（limit まで）と、1つ目の解
export function countSolutions(puzzle, limit = 2) {
    let count = 0;
    let first = null;
    const search = (start) => {
        const grid = start.slice();
        if (!spread(puzzle, grid, 2)) return;
        const cell = grid.indexOf(UNKNOWN);
        if (cell < 0) {
            if (!count) first = grid;
            count++;
            return;
        }
        for (const value of [ROCK, OPEN]) {
            if (count >= limit) return;
            const next = grid.slice();
            next[cell] = value;
            search(next);
        }
    };
    search(gridOf(puzzle));
    return { count, grid: first };
}

// 洞窟の形：全部洞窟から始めて、端か岩のとなりを、洞窟が分かれないように岩にしていく
function makeShape({ width, height, rocks }, random) {
    const { neighbors, border } = shapeOf(width, height);
    const grid = new Array(width * height).fill(OPEN);
    const onBorder = new Set(border);
    let placed = 0;
    for (let tries = 0; placed < rocks && tries < rocks * 20; tries++) {
        const cell = randomInt(random, grid.length);
        if (grid[cell] === ROCK || (!onBorder.has(cell) && !neighbors[cell].some(n => grid[n] === ROCK))) continue;
        grid[cell] = ROCK;
        const start = grid.indexOf(OPEN);
        const seen = flood(neighbors, [start], i => grid[i] === OPEN);
        if (grid.some((v, i) => v === OPEN && !seen[i])) grid[cell] = OPEN;
        else placed++;
    }
    return grid;
}

// 全部の洞窟のマスに数字を書き、理屈で解けるまま、減らしていく
function attempt(spec, random) {
    const { width, height, level } = spec;
    const shape = makeShape(spec, random);
    const puzzle = { width, height, numbers: new Array(width * height).fill(0) };
    const full = { width, height, numbers: puzzle.numbers.slice() };
    for (let c = 0; c < shape.length; c++) {
        if (shape[c] === OPEN) puzzle.numbers[c] = sight(full, shape, c).known;
    }
    if (!solveGrid(puzzle, level).solved) return null;
    for (const c of shuffle(shape.flatMap((v, i) => (v === OPEN ? [i] : [])), random)) {
        const value = puzzle.numbers[c];
        puzzle.numbers[c] = 0;
        if (!solveGrid(puzzle, level).solved) puzzle.numbers[c] = value;
    }
    return puzzle;
}

// 同じシードと難しさなら同じ問題。その難しさの理屈が要る問題になるまで、何回か作り直す
export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    let found = null;
    for (let i = 0; i < 30; i++) {
        const puzzle = attempt(spec, random);
        if (!puzzle) continue;
        found = puzzle;
        if (spec.level === 1 || !solveGrid(puzzle, spec.level - 1).solved) break;
    }
    return found;
}
