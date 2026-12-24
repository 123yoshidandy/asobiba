/**
 * ビルの見える数（Skyscrapers）のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { size, clues: { top, bottom, left, right }, givens }
 *         clues は外の数字（長さ size。0 は出さない）。top・bottom は列ごと（左から）、left・right は行ごと（上から）
 *         givens はマスごとの最初の数字（0 は空き）
 * 状態  { values, notes }   values はマスごとの数字（最初の数字も入る）。notes は候補のメモ（ビット d が数字 d）
 * 入力  { type: 'set' | 'note', cell, value }
 *
 * 空き地の盤（variant: 'park'）：どの行・列にも、空き地が1つと、高さ 1〜size−1 のビルが1つずつ。
 *         空き地はマスの値 size で表す（見える数を数えるときは高さ 0）。どの種類かはシードで決まる（variantSeed）
 *
 * 解く理屈（level）：1＝外の数字から置ける高さの上限・1つに決まるマス、2＝列の並び方をすべて調べる
 */

import { createRandom, shuffle } from '../../random.js';

export const SPECS = {
    easy: { size: 4, level: 1, extra: 4 },
    normal: { size: 5, level: 2, extra: 3 },
    hard: { size: 6, level: 2, extra: 0 }
};
export const SIDES = ['top', 'bottom', 'left', 'right'];

// シードの置き場：ふだんの乱数のシード（2^32 未満）とは重ならない所。乱数に使うのは下の32ビットだけ
const PARK_BASE = 2 ** 40;
export const variantSeed = (variant, seed) => (variant === 'park' ? PARK_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (seed >= PARK_BASE ? 'park' : 'standard');
export const isPark = (puzzle) => puzzle.variant === 'park';
// いちばん高いビル
export const tallestOf = (puzzle) => (isPark(puzzle) ? puzzle.size - 1 : puzzle.size);
// マスの値の並びを、ビルの高さの並びにする（空き地は 0）
export const heightsOf = (puzzle, line) => (isPark(puzzle) ? line.map(v => (v === puzzle.size ? 0 : v)) : line);

export function visible(heights) {
    let max = 0;
    let count = 0;
    for (const h of heights) if (h > max) { max = h; count++; }
    return count;
}

const unitCache = new Map();
// 行と列。a は先頭側（左・上）の数字、b は反対側（右・下）
export function unitsOf(size) {
    if (!unitCache.has(size)) {
        const units = [];
        for (let i = 0; i < size; i++) units.push({ kind: 'row', index: i, a: 'left', b: 'right', cells: Array.from({ length: size }, (_, x) => i * size + x) });
        for (let i = 0; i < size; i++) units.push({ kind: 'col', index: i, a: 'top', b: 'bottom', cells: Array.from({ length: size }, (_, y) => y * size + i) });
        unitCache.set(size, units);
    }
    return unitCache.get(size);
}

const permCache = new Map();
function permutations(size, park) {
    const key = park ? `p${size}` : size;
    if (!permCache.has(key)) {
        const list = [];
        const walk = (line, used) => {
            if (line.length === size) {
                const heights = park ? line.map(v => (v === size ? 0 : v)) : line;
                list.push({ line, front: visible(heights), back: visible([...heights].reverse()) });
                return;
            }
            for (let v = 1; v <= size; v++) if (!(used & (1 << v))) walk([...line, v], used | (1 << v));
        };
        walk([], 0);
        permCache.set(key, list);
    }
    return permCache.get(key);
}

const single = (mask) => (mask && !(mask & (mask - 1)) ? 31 - Math.clz32(mask) : 0);

// 盤の数字から候補を作る（同じ行・列の数字を除く）
function startCandidates(size, values) {
    const all = (1 << (size + 1)) - 2;
    const cand = values.map(v => (v ? 1 << v : all));
    for (const unit of unitsOf(size)) {
        let used = 0;
        for (const c of unit.cells) if (values[c]) used |= 1 << values[c];
        for (const c of unit.cells) if (!values[c]) cand[c] &= ~used;
    }
    return cand;
}

// 次に決まるマスを1つ。なければ null（stuck）。events は、そのマスの候補を減らした理由
export function nextDeduction(puzzle, values, level = 2) {
    const { size, clues } = puzzle;
    const units = unitsOf(size);
    const cand = startCandidates(size, values);
    const events = [];
    const narrow = (cell, mask, event) => {
        if (values[cell] || (cand[cell] & mask) === cand[cell]) return false;
        events.push({ ...event, cell, removed: cand[cell] & ~mask });
        cand[cell] &= mask;
        return true;
    };
    const found = () => {
        for (let c = 0; c < values.length; c++) {
            const v = values[c] ? 0 : single(cand[c]);
            if (v) return { rule: 'naked', cell: c, value: v, events: events.filter(e => e.cell === c) };
        }
        for (const unit of units) {
            for (let v = 1; v <= size; v++) {
                if (unit.cells.some(c => values[c] === v)) continue;
                const spots = unit.cells.filter(c => !values[c] && cand[c] & (1 << v));
                if (spots.length === 1) {
                    return { rule: 'hidden', unit, cell: spots[0], value: v, events: events.filter(e => unit.cells.includes(e.cell) && e.removed & (1 << v)) };
                }
            }
        }
        return null;
    };
    // 外の数字から：手前から d マス目（0 始まり）には、いちばん高い値 − 数字 ＋ 1 ＋ d までしか置けない。数字が 1 なら手前はいちばん高いビル
    // （空き地の盤では、どのマスも空き地になれる）
    const tall = tallestOf(puzzle);
    const parkBit = isPark(puzzle) ? 1 << size : 0;
    for (const unit of units) {
        for (const side of [unit.a, unit.b]) {
            const clue = clues[side][unit.index];
            if (!clue) continue;
            const cells = side === unit.a ? unit.cells : [...unit.cells].reverse();
            if (clue === 1) narrow(cells[0], (1 << tall) | parkBit, { type: 'one', side, clue });
            cells.forEach((cell, d) => {
                const max = tall - clue + 1 + d;
                if (max < tall) narrow(cell, ((1 << (max + 1)) - 1) | parkBit, { type: 'bound', side, clue, max });
            });
        }
    }
    for (;;) {
        const hit = found();
        if (hit) return hit;
        if (level < 2) return null;
        let changed = false;
        for (const unit of units) {
            const a = clues[unit.a][unit.index];
            const b = clues[unit.b][unit.index];
            const union = new Array(size).fill(0);
            for (const p of permutations(size, isPark(puzzle))) {
                if ((a && p.front !== a) || (b && p.back !== b)) continue;
                if (unit.cells.some((c, i) => !(cand[c] & (1 << p.line[i])))) continue;
                p.line.forEach((v, i) => { union[i] |= 1 << v; });
            }
            unit.cells.forEach((c, i) => { if (narrow(c, union[i], { type: 'line', unit, a, b })) changed = true; });
        }
        if (!changed) return null;
    }
}

export function propagate(puzzle, values, level = 2) {
    const grid = values.slice();
    for (;;) {
        const d = nextDeduction(puzzle, grid, level);
        if (!d) return grid;
        grid[d.cell] = d.value;
    }
}

// 決まりを破っているマスと、その理由
export function violations(puzzle, values) {
    const { size, clues } = puzzle;
    const bad = new Set();
    let reason = '';
    const note = (cells, text) => {
        cells.forEach(c => bad.add(c));
        reason ||= text;
    };
    for (const unit of unitsOf(size)) {
        const line = unit.cells.map(c => values[c]);
        const same = unit.cells.filter((c, i) => line[i] && line.indexOf(line[i]) !== line.lastIndexOf(line[i]));
        const where = unit.kind === 'row' ? '行' : '列';
        const parks = isPark(puzzle) && same.some(c => values[c] === size);
        if (same.length) note(same, parks ? `同じ${where}に、空き地が2つ以上あります` : `同じ${where}に、同じ高さがあります`);
        if (!line.every(Boolean)) continue;
        for (const side of [unit.a, unit.b]) {
            const clue = clues[side][unit.index];
            const heights = heightsOf(puzzle, line);
            const seen = visible(side === unit.a ? heights : [...heights].reverse());
            if (clue && seen !== clue) note(unit.cells, `外の数字 ${clue} のところ、実際には ${seen} 棟見えます`);
        }
    }
    return { cells: [...bad].sort((a, b) => a - b), reason };
}

export function countSolutions(puzzle, limit = 2) {
    let count = 0;
    let solution = null;
    const search = (start) => {
        const grid = propagate(puzzle, start, 2);
        if (violations(puzzle, grid).cells.length) return;
        const cell = grid.indexOf(0);
        if (cell < 0) {
            count++;
            solution ??= grid;
            return;
        }
        const cand = startCandidates(puzzle.size, grid);
        for (let v = 1; v <= puzzle.size && count < limit; v++) {
            if (!(cand[cell] & (1 << v))) continue;
            const next = grid.slice();
            next[cell] = v;
            search(next);
        }
    };
    search(puzzle.givens);
    return { count, solution };
}

export function generate(seed, difficulty) {
    const { size, level, extra } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const extraFields = variantOfSeed(seed) === 'park' ? { variant: 'park' } : {};
    const range = () => shuffle(Array.from({ length: size }, (_, i) => i), random);
    const [rows, cols, digits] = [range(), range(), range()];
    const answer = rows.flatMap(r => cols.map(c => digits[(r + c) % size] + 1));
    const clues = Object.fromEntries(SIDES.map(side => [side, new Array(size).fill(0)]));
    for (const unit of unitsOf(size)) {
        const line = heightsOf({ size, ...extraFields }, unit.cells.map(c => answer[c]));
        clues[unit.a][unit.index] = visible(line);
        clues[unit.b][unit.index] = visible([...line].reverse());
    }
    const puzzle = { size, ...extraFields, clues, givens: new Array(size * size).fill(0) };
    // 外の数字だけで決まらないマスには、最初の数字を足す
    const added = [];
    for (;;) {
        const grid = propagate(puzzle, puzzle.givens, level);
        const open = grid.flatMap((v, i) => (v ? [] : [i]));
        if (!open.length) break;
        const cell = open[Math.floor(random() * open.length)];
        puzzle.givens[cell] = answer[cell];
        added.push(cell);
    }
    const solves = () => propagate(puzzle, puzzle.givens, level).every(Boolean);
    const removed = [];
    const tryRemove = (list, index) => {
        const keep = list[index];
        list[index] = 0;
        if (solves()) removed.push([list, index, keep]);
        else list[index] = keep;
    };
    // 最初の数字を先に減らしてから、外の数字を減らす
    for (const cell of shuffle(added, random)) tryRemove(puzzle.givens, cell);
    const spots = SIDES.flatMap(side => clues[side].map((_, i) => [side, i]));
    for (const [side, i] of shuffle(spots, random)) tryRemove(clues[side], i);
    for (const [list, index, value] of shuffle(removed.filter(([list]) => list !== puzzle.givens), random).slice(0, extra)) list[index] = value;
    return puzzle;
}
