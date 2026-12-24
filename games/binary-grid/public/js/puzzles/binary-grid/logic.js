/**
 * ゼロイチならべ（Binary Puzzle）のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { size, givens }          size は偶数。givens はマスごとの最初の印（0 空き・1 は「0」・2 は「1」）
 * 状態  { values, notes }         values は最初の印も含むマスごとの印。notes はメモの印（0〜2）
 * 入力  { type: 'set' | 'note', cell, value }   value は 0（消す）・1（0の印）・2（1の印）
 *
 * 決まり：どの行・列も 0 と 1 が同じ数。同じ印は縦にも横にも3つ続かない。行どうし・列どうしで同じ並びはない
 * 解く理屈（level）：1＝2つ並び・はさみ・数の上限、2＝同じ並びを避ける、3＝その列に入る並び方をすべて調べる
 */

import { createRandom, shuffle } from '../../random.js';

export const SPECS = {
    easy: { size: 6, level: 1, extra: 6 },
    normal: { size: 8, level: 2, extra: 4 },
    hard: { size: 8, level: 3, extra: 0 }
};

export const digitOf = (value) => String(value - 1);
const other = (value) => 3 - value;

const unitCache = new Map();
export function unitsOf(size) {
    if (!unitCache.has(size)) {
        const units = [];
        for (let i = 0; i < size; i++) units.push({ kind: 'row', index: i, cells: Array.from({ length: size }, (_, x) => i * size + x) });
        for (let i = 0; i < size; i++) units.push({ kind: 'col', index: i, cells: Array.from({ length: size }, (_, y) => y * size + i) });
        unitCache.set(size, units);
    }
    return unitCache.get(size);
}

const patternCache = new Map();
// 決まり（同じ数・3つ続かない）に合う1列の並びをすべて
export function linePatterns(size) {
    if (!patternCache.has(size)) {
        const list = [];
        const walk = (line, ones) => {
            if (line.length === size) {
                if (ones === size / 2) list.push(line);
                return;
            }
            for (const v of [1, 2]) {
                const k = line.length;
                if (k >= 2 && line[k - 1] === v && line[k - 2] === v) continue;
                const next = ones + (v === 2 ? 1 : 0);
                if (next > size / 2 || k + 1 - next > size / 2) continue;
                walk([...line, v], next);
            }
        };
        walk([], 0);
        patternCache.set(size, list);
    }
    return patternCache.get(size);
}

// その列に、まだ入れられる並び（同じ向きの、埋まっている列と同じ並びは除く）
function candidatesFor(size, values, unit, avoidSame = true) {
    const done = avoidSame
        ? unitsOf(size).filter(u => u.kind === unit.kind && u.index !== unit.index && u.cells.every(c => values[c]))
        : [];
    return linePatterns(size).filter(p => unit.cells.every((c, i) => !values[c] || values[c] === p[i])
        && !done.some(u => u.cells.every((c, i) => values[c] === p[i])));
}

// 理屈で決まるマスを1つ。なければ null
export function nextDeduction(size, values, level = 3) {
    const units = unitsOf(size);
    for (const unit of units) {
        const c = unit.cells;
        for (let i = 0; i + 1 < size; i++) {
            const v = values[c[i]];
            if (!v || values[c[i + 1]] !== v) continue;
            for (const j of [i - 1, i + 2]) {
                if (j >= 0 && j < size && !values[c[j]]) return { rule: 'pair', unit, cell: c[j], value: other(v), from: [c[i], c[i + 1]] };
            }
        }
        for (let i = 0; i + 2 < size; i++) {
            const v = values[c[i]];
            if (v && values[c[i + 2]] === v && !values[c[i + 1]]) return { rule: 'sandwich', unit, cell: c[i + 1], value: other(v), from: [c[i], c[i + 2]] };
        }
    }
    for (const unit of units) {
        const empty = unit.cells.find(c => !values[c]);
        if (empty === undefined) continue;
        for (const v of [1, 2]) {
            const same = unit.cells.filter(c => values[c] === v);
            if (same.length === size / 2) return { rule: 'balance', unit, cell: empty, value: other(v), from: same };
        }
    }
    if (level < 2) return null;
    for (const unit of units) {
        const empties = unit.cells.filter(c => !values[c]);
        if (empties.length !== 2) continue;
        for (const u of units) {
            if (u.kind !== unit.kind || u.index === unit.index || !u.cells.every(c => values[c])) continue;
            if (!unit.cells.every((c, i) => !values[c] || values[c] === values[u.cells[i]])) continue;
            const at = unit.cells.indexOf(empties[0]);
            return { rule: 'duplicate', unit, twin: u, cell: empties[0], value: other(values[u.cells[at]]), from: u.cells };
        }
    }
    if (level < 3) return null;
    for (const unit of units) {
        if (unit.cells.every(c => values[c])) continue;
        const list = candidatesFor(size, values, unit);
        if (!list.length) continue;
        for (let i = 0; i < size; i++) {
            const c = unit.cells[i];
            if (values[c] || !list.every(p => p[i] === list[0][i])) continue;
            return { rule: 'lines', unit, cell: c, value: list[0][i], count: list.length, from: unit.cells.filter(x => values[x]) };
        }
    }
    return null;
}

// 理屈だけで解き進めた盤
export function propagate(size, values, level = 3) {
    const grid = values.slice();
    for (;;) {
        const d = nextDeduction(size, grid, level);
        if (!d) return grid;
        grid[d.cell] = d.value;
    }
}

// 決まりを破っているマスと、その理由
export function violations(size, values) {
    const bad = new Set();
    let reason = '';
    const note = (cells, text) => {
        cells.forEach(c => bad.add(c));
        reason ||= text;
    };
    const full = [];
    for (const unit of unitsOf(size)) {
        const c = unit.cells;
        for (let i = 0; i + 2 < size; i++) {
            const v = values[c[i]];
            if (v && values[c[i + 1]] === v && values[c[i + 2]] === v) note([c[i], c[i + 1], c[i + 2]], '同じ数字が3つ続いています');
        }
        for (const v of [1, 2]) {
            const same = c.filter(x => values[x] === v);
            if (same.length > size / 2) note(same, `1列の ${digitOf(v)} は ${size / 2} 個までです`);
        }
        if (c.every(x => values[x])) {
            const key = `${unit.kind}:${c.map(x => values[x]).join('')}`;
            const twin = full.find(f => f.key === key);
            if (twin) note([...c, ...twin.cells], `同じ並びの${unit.kind === 'row' ? '行' : '列'}があります`);
            full.push({ key, cells: c });
        }
    }
    return { cells: [...bad].sort((a, b) => a - b), reason };
}

// 解を limit まで数える
export function countSolutions(puzzle, limit = 2) {
    const { size, givens } = puzzle;
    let count = 0;
    let solution = null;
    const search = (start) => {
        const grid = propagate(size, start, 3);
        if (violations(size, grid).cells.length) return;
        if (unitsOf(size).some(u => !candidatesFor(size, grid, u, false).length)) return;
        const cell = grid.indexOf(0);
        if (cell < 0) {
            count++;
            solution ??= grid;
            return;
        }
        for (const v of [1, 2]) {
            if (count >= limit) return;
            const next = grid.slice();
            next[cell] = v;
            search(next);
        }
    };
    search(givens);
    return { count, solution };
}

// 決まりに合う盤を1つ
function filledGrid(size, random) {
    const rows = [];
    const fits = (row) => {
        if (rows.some(r => r === row)) return false;
        const k = rows.length;
        for (let x = 0; x < size; x++) {
            if (k >= 2 && rows[k - 1][x] === row[x] && rows[k - 2][x] === row[x]) return false;
            let same = 1;
            for (let y = 0; y < k; y++) if (rows[y][x] === row[x]) same++;
            if (same > size / 2) return false;
        }
        return true;
    };
    let tries = 0;
    const build = () => {
        if (rows.length === size) {
            const cols = new Set(Array.from({ length: size }, (_, x) => rows.map(r => r[x]).join('')));
            return cols.size === size;
        }
        for (const row of shuffle(linePatterns(size).slice(), random)) {
            if (++tries > 4000) return false;
            if (!fits(row)) continue;
            rows.push(row);
            if (build()) return true;
            rows.pop();
        }
        return false;
    };
    while (!build()) {
        rows.length = 0;
        tries = 0;
    }
    return rows.flat();
}

const solves = (size, givens, level) => propagate(size, givens, level).every(v => v);

function dig(size, level, random) {
    const givens = filledGrid(size, random);
    const removed = [];
    for (const cell of shuffle(givens.map((_, i) => i), random)) {
        const keep = givens[cell];
        givens[cell] = 0;
        if (solves(size, givens, level)) removed.push([cell, keep]);
        else givens[cell] = keep;
    }
    return { givens, removed };
}

export function generate(seed, difficulty) {
    const { size, level, extra } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    let made = dig(size, level, random);
    // むずかしいは、並び方を調べないと解けない問題を選ぶ（回数で打ち切る）
    for (let i = 0; level === 3 && i < 20 && solves(size, made.givens, 2); i++) made = dig(size, level, random);
    for (const [cell, value] of shuffle(made.removed, random).slice(0, extra)) made.givens[cell] = value;
    return { size, givens: made.givens };
}
