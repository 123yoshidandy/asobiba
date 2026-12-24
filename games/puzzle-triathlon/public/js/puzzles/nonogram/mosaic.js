// games/nonogram からコピーしたファイル。ここでは直さず、games/nonogram で直してから同期する
/**
 * モザイク絵：マスの数字は、そのマスと周りの8マス（盤の中だけ）で塗るマスの数。DOM に触れない
 * 問題：{ width, height, around: [0〜9 か null（数字なし）…] }。状態と入力は白黒のお絵かきロジックと同じ
 * 理屈（level）：1＝数字1つから決まる（塗りがそろった・残りを全部塗る）、2＝近い2つの数字の重なりを比べる
 * どれも理屈で全部決まる問題だけを作るので、解は1つ
 */

import { createRandom, randomInt, shuffle } from '../../random.js';
import { SIZES, randomPicture } from './logic.js';

const UNKNOWN = -1;

const cache = new Map();
// マスごとの、そのマスと周りのマス
export function aroundCells(width, height) {
    const key = `${width}x${height}`;
    if (!cache.has(key)) {
        cache.set(key, Array.from({ length: width * height }, (_, i) => {
            const r = Math.floor(i / width);
            const c = i % width;
            const list = [];
            for (let y = Math.max(0, r - 1); y <= Math.min(height - 1, r + 1); y++) {
                for (let x = Math.max(0, c - 1); x <= Math.min(width - 1, c + 1); x++) list.push(y * width + x);
            }
            return list;
        }));
    }
    return cache.get(key);
}

// 数字1つの今の様子：{ rest（あと何マス塗るか）, open（未定のマス） }
function clueState(puzzle, grid, i) {
    let rest = puzzle.around[i];
    const open = [];
    for (const cell of aroundCells(puzzle.width, puzzle.height)[i]) {
        if (grid[cell] === 1) rest--;
        else if (grid[cell] === UNKNOWN) open.push(cell);
    }
    return { rest, open };
}

// 数字1つから決まるマス：{ clue, fill, empty }（なければ null。矛盾していれば false）
export function singleStep(puzzle, grid, i) {
    if (puzzle.around[i] === null) return null;
    const { rest, open } = clueState(puzzle, grid, i);
    if (rest < 0 || rest > open.length) return false;
    if (!open.length) return null;
    if (rest === 0) return { clue: i, fill: [], empty: open };
    if (rest === open.length) return { clue: i, fill: open, empty: [] };
    return null;
}

// 近い数字 i と j の重なりから決まるマス：i の残りが j より「i だけのマス」の数だけ多ければ、i だけのマスは塗り、j だけのマスは塗らない
export function pairStep(puzzle, grid, i) {
    if (puzzle.around[i] === null) return null;
    const { width, height } = puzzle;
    const a = clueState(puzzle, grid, i);
    if (!a.open.length) return null;
    const r = Math.floor(i / width);
    const c = i % width;
    for (let y = Math.max(0, r - 2); y <= Math.min(height - 1, r + 2); y++) {
        for (let x = Math.max(0, c - 2); x <= Math.min(width - 1, c + 2); x++) {
            const j = y * width + x;
            if (j === i || puzzle.around[j] === null) continue;
            const b = clueState(puzzle, grid, j);
            const fill = a.open.filter(cell => !b.open.includes(cell));
            if (a.rest - b.rest !== fill.length) continue;
            const empty = b.open.filter(cell => !a.open.includes(cell));
            if (fill.length || empty.length) return { clue: i, other: j, fill, empty };
        }
    }
    return null;
}

// grid（-1・0・1）を、決まらなくなるまで進める（書き換える）。矛盾がなければ true
export function propagateMosaic(puzzle, grid, level = 2) {
    const n = grid.length;
    const apply = (step) => {
        step.fill.forEach(cell => { grid[cell] = 1; });
        step.empty.forEach(cell => { grid[cell] = 0; });
    };
    for (let changed = true; changed;) {
        changed = false;
        for (let i = 0; i < n; i++) {
            const step = singleStep(puzzle, grid, i);
            if (step === false) return false;
            if (step) { apply(step); changed = true; }
        }
        if (changed || level < 2) continue;
        for (let i = 0; i < n && !changed; i++) {
            const step = pairStep(puzzle, grid, i);
            if (step) { apply(step); changed = true; }
        }
    }
    return true;
}

export const solveGrid = (puzzle, level = 2) => {
    const grid = new Array(puzzle.width * puzzle.height).fill(UNKNOWN);
    return propagateMosaic(puzzle, grid, level) ? grid : null;
};
const solvable = (puzzle, level) => {
    const grid = solveGrid(puzzle, level);
    return Boolean(grid) && !grid.includes(UNKNOWN);
};

export function countMosaicSolutions(puzzle, limit = 2) {
    let count = 0;
    let first = null;
    const search = (grid) => {
        if (count >= limit || !propagateMosaic(puzzle, grid)) return;
        const open = grid.indexOf(UNKNOWN);
        if (open < 0) {
            count++;
            first ??= grid.slice();
            return;
        }
        for (const value of [1, 0]) {
            const next = grid.slice();
            next[open] = value;
            search(next);
        }
    };
    search(new Array(puzzle.width * puzzle.height).fill(UNKNOWN));
    return { count, grid: first };
}

// 作り方：難しさごとの理屈の段と、抜いた数字のうち戻す割合
const SPECS = { easy: { level: 1, back: 0.4 }, normal: { level: 1, back: 0.2 }, hard: { level: 2, back: 0 } };

export function generateMosaic(seed, difficulty = 'normal') {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const { level, back } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const cells = aroundCells(size, size);
    for (let attempt = 0; attempt < 200; attempt++) {
        const grid = randomPicture(size, random, 0.45 + random() * 0.15);
        const filled = grid.reduce((a, b) => a + b, 0);
        if (filled < size * size * 0.25 || filled > size * size * 0.75) continue;
        const puzzle = { width: size, height: size, around: [] };
        // 数字を全部出しても決まらない所は、絵のマスを入れ替える
        let ready = false;
        for (let fix = 0; fix <= size * 4 && !ready; fix++) {
            puzzle.around = cells.map(list => list.reduce((sum, cell) => sum + grid[cell], 0));
            const known = solveGrid(puzzle, level);
            const open = known.flatMap((value, i) => (value === UNKNOWN ? [i] : []));
            if (!open.length) ready = true;
            else {
                const cell = open[randomInt(random, open.length)];
                grid[cell] = 1 - grid[cell];
            }
        }
        if (!ready) continue;
        const removed = [];
        for (const i of shuffle(Array.from({ length: size * size }, (_, i) => i), random)) {
            const clue = puzzle.around[i];
            puzzle.around[i] = null;
            if (solvable(puzzle, level)) removed.push([i, clue]);
            else puzzle.around[i] = clue;
        }
        for (const [i, clue] of shuffle(removed, random).slice(0, Math.round(removed.length * back))) puzzle.around[i] = clue;
        return puzzle;
    }
    throw new Error('モザイク絵の問題を作れませんでした');
}
