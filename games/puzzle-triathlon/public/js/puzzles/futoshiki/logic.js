// games/futoshiki からコピーしたファイル。ここでは直さず、games/futoshiki で直してから同期する
/**
 * 不等式（フトシキ）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ size, givens: [0|1..size …], lt: [[a, b] …] }
 *   givens  最初からある数字（0 は空き。左上から行ごと）
 *   lt      不等号。[a, b] は「マス a の数字 ＜ マス b の数字」（a と b は上下か左右に隣りあうマス）
 * 状態：{ values: [0|1..size …], notes: [ビット …] }（values は書いた数字で、最初からある数字のマスは 0 のまま。notes はメモの数字（1 << 数字））
 * 入力：{ type: 'set', cell, value }（数字を書く。value 0 で消す。どちらもそのマスのメモは消える）
 *       { type: 'note', cell, value }（メモの数字を付け外しする。数字を書いたマスには付けない）
 *
 * 問題は、ラテン方陣（どの行・列にも 1〜size が1つずつ）をシードで作り、そこから成り立つ不等号と数字を、
 * 「理屈だけで解ける」まま（＝解が1つのまま）減らして作る。理屈は、次の3つだけ（solveByLogic）：
 *   1. 同じ行・列にある数字は入らない。候補が1つになったマスは、その数字に決まる
 *   2. 行や列の中で、ある数字が入れるマスが1つだけなら、そこに入る
 *   3. 不等号：「小さい側」は大きい側の最大より小さく、「大きい側」は小さい側の最小より大きい
 */

import { createRandom, shuffle } from '../../random.js';

// 難しさごとの大きさ（hard は数字を先に減らすので、不等号だけが頼りになる）
export const SPECS = {
    easy: { size: 4, givensFirst: false },
    normal: { size: 5, givensFirst: false },
    hard: { size: 6, givensFirst: true }
};

export const bitOf = (digit) => 1 << digit;
export const bitCount = (mask) => {
    let count = 0;
    for (let m = mask; m; m &= m - 1) count++;
    return count;
};
export const digitsOf = (mask) => {
    const digits = [];
    for (let d = 1; mask >> d; d++) if (mask & bitOf(d)) digits.push(d);
    return digits;
};
const lowestDigit = (mask) => 31 - Math.clz32(mask & -mask);
const highestDigit = (mask) => 31 - Math.clz32(mask);

// ---------- 盤の形（行・列） ----------

const geometryCache = new Map();
export function geometry(size) {
    if (geometryCache.has(size)) return geometryCache.get(size);
    const n = size * size;
    const units = [];  // { kind: 'row'|'col', index, cells }
    for (let r = 0; r < size; r++) units.push({ kind: 'row', index: r, cells: Array.from({ length: size }, (_, c) => r * size + c) });
    for (let c = 0; c < size; c++) units.push({ kind: 'col', index: c, cells: Array.from({ length: size }, (_, r) => r * size + c) });
    const peers = Array.from({ length: n }, (_, i) => {
        const r = Math.floor(i / size);
        const c = i % size;
        return [...units[r].cells, ...units[size + c].cells].filter(cell => cell !== i);
    });
    const geo = { size, n, full: (1 << (size + 1)) - 2, units, peers };
    geometryCache.set(size, geo);
    return geo;
}

// 隣りあうマスか（上下か左右）
export const adjacent = (size, a, b) => {
    const d = Math.abs(a - b);
    return (d === 1 && Math.floor(a / size) === Math.floor(b / size)) || d === size;
};

// 向き（マス a から見た、隣のマス b の向き）
export const directionName = (size, a, b) => (b === a + 1 ? '右' : b === a - 1 ? '左' : b === a + size ? '下' : '上');

// 最初からある数字と書いた数字を合わせた盤
export const filledGrid = (puzzle, values) => puzzle.givens.map((g, i) => g || values[i] || 0);

// 不等号の、マスごとの索引（less：このマスより大きくなければならないマス。greater：このマスより小さくなければならないマス）
const relationCache = new WeakMap();
export function relations(puzzle) {
    let found = relationCache.get(puzzle);
    if (!found) {
        found = Array.from({ length: puzzle.size * puzzle.size }, () => ({ bigger: [], smaller: [] }));
        for (const [a, b] of puzzle.lt) {
            found[a].bigger.push(b);   // a ＜ b：b は a より大きい
            found[b].smaller.push(a);
        }
        relationCache.set(puzzle, found);
    }
    return found;
}

// 書いた数字が不等号に反している組（両方が埋まっているものだけ）
export const violations = (puzzle, grid) => puzzle.lt.filter(([a, b]) => grid[a] && grid[b] && grid[a] >= grid[b]);

// ---------- 解の数え上げ ----------

// 解の数（limit まで）と、1つ目の解（数字の盤）
export function countSolutions(puzzle, limit = 2, grid = puzzle.givens) {
    const { size, n, full } = geometry(puzzle.size);
    const rel = relations(puzzle);
    const cells = grid.slice();
    const rowMask = new Int32Array(size);
    const colMask = new Int32Array(size);
    const okWithNeighbors = (i, d) => rel[i].bigger.every(j => !cells[j] || cells[j] > d) && rel[i].smaller.every(j => !cells[j] || cells[j] < d);
    for (let i = 0; i < n; i++) {
        const d = cells[i];
        if (!d) continue;
        const r = Math.floor(i / size);
        const c = i % size;
        if ((rowMask[r] | colMask[c]) & bitOf(d) || !okWithNeighbors(i, d)) return { count: 0, grid: null };
        rowMask[r] |= bitOf(d);
        colMask[c] |= bitOf(d);
    }
    // 理屈だけで最後まで解ける盤なら、解は1つ（理屈は、どれも「そうなるしかない」という推論）。探さずに答える
    const byLogic = solveByLogic(puzzle, grid);
    if (byLogic && violations(puzzle, byLogic).length === 0) return { count: 1, grid: byLogic };
    let count = 0;
    let first = null;
    const search = () => {
        // 候補がいちばん少ない空きマスから
        let best = -1;
        let bestMask = 0;
        let bestCount = size + 1;
        for (let i = 0; i < n; i++) {
            if (cells[i]) continue;
            let mask = full & ~(rowMask[Math.floor(i / size)] | colMask[i % size]);
            for (let m = mask; m; m &= m - 1) {
                const d = lowestDigit(m);
                if (!okWithNeighbors(i, d)) mask &= ~bitOf(d);
            }
            const k = bitCount(mask);
            if (k < bestCount) {
                best = i;
                bestMask = mask;
                bestCount = k;
                if (k <= 1) break;
            }
        }
        if (best < 0) {
            count++;
            if (!first) first = cells.slice();
            return count >= limit;
        }
        const r = Math.floor(best / size);
        const c = best % size;
        for (let mask = bestMask; mask; mask &= mask - 1) {
            const d = lowestDigit(mask);
            const bit = bitOf(d);
            cells[best] = d;
            rowMask[r] |= bit;
            colMask[c] |= bit;
            const stop = search();
            rowMask[r] &= ~bit;
            colMask[c] &= ~bit;
            cells[best] = 0;
            if (stop) return true;
        }
        return false;
    };
    search();
    return { count, grid: first };
}

// ---------- 理屈で解く（問題の難しさの確かめとヒント） ----------

// 盤から、各空きマスの候補（ビット）。同じ行・列にある数字を除いたもの
export function candidatesOf(geo, grid) {
    return grid.map((d, i) => {
        if (d) return 0;
        let used = 0;
        for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
        return geo.full & ~used;
    });
}

// 数字を置く：そのマスの候補を空にして、同じ行・列の候補から外す
function place(geo, grid, cand, cell, value) {
    grid[cell] = value;
    cand[cell] = 0;
    const bit = bitOf(value);
    for (const p of geo.peers[cell]) cand[p] &= ~bit;
}

// 理屈1・2で決まる数字を1つ探す（なければ null）
// { cell, value, kind: 'naked' } は、候補が1つだけのマス。{ cell, value, kind: 'hidden', unit } は、行や列の中でその数字が入れるのがそこだけ
export function findPlacement(geo, grid, cand) {
    for (let i = 0; i < geo.n; i++) {
        if (!grid[i] && bitCount(cand[i]) === 1) return { cell: i, value: lowestDigit(cand[i]), kind: 'naked' };
    }
    for (const unit of geo.units) {
        let present = 0;
        for (const cell of unit.cells) if (grid[cell]) present |= bitOf(grid[cell]);
        for (let d = 1; d <= geo.size; d++) {
            if (present & bitOf(d)) continue;
            let only = -1;
            let many = false;
            for (const cell of unit.cells) {
                if (!grid[cell] && cand[cell] & bitOf(d)) {
                    if (only >= 0) { many = true; break; }
                    only = cell;
                }
            }
            if (!many && only >= 0) return { cell: only, value: d, kind: 'hidden', unit };
        }
    }
    return null;
}

// 理屈3：不等号で、候補を減らす。減らした分を events に残す（ヒントの説明に使う）。減らせたら true
// events の1つ：{ cell, value（外した数字）, other（不等号の相手のマス）, side: 'smaller'（このマスが小さい側）か 'bigger'、bound（相手の最大か最小）}
export function pruneByInequalities(puzzle, grid, cand, events = null) {
    const bounds = (i) => (grid[i] ? [grid[i], grid[i]] : cand[i] ? [lowestDigit(cand[i]), highestDigit(cand[i])] : [1, puzzle.size]);
    let changed = false;
    for (const [a, b] of puzzle.lt) {
        if (!grid[a]) {
            const high = bounds(b)[1];
            for (let d = high; d <= puzzle.size; d++) {
                if (cand[a] & bitOf(d)) {
                    cand[a] &= ~bitOf(d);
                    changed = true;
                    events?.push({ cell: a, value: d, other: b, side: 'smaller', bound: high });
                }
            }
        }
        if (!grid[b]) {
            const low = bounds(a)[0];
            for (let d = 1; d <= low; d++) {
                if (cand[b] & bitOf(d)) {
                    cand[b] &= ~bitOf(d);
                    changed = true;
                    events?.push({ cell: b, value: d, other: a, side: 'bigger', bound: low });
                }
            }
        }
    }
    return changed;
}

// 理屈だけで、次に決まる数字を1つ探す（grid は変えない）。{ placement, events, cand }。行きづまれば placement は null
export function nextDeduction(puzzle, grid) {
    const geo = geometry(puzzle.size);
    const work = grid.slice();
    const cand = candidatesOf(geo, work);
    const events = [];
    for (let guard = 0; guard < 200; guard++) {
        const placement = findPlacement(geo, work, cand);
        if (placement) return { placement, events, cand };
        if (!pruneByInequalities(puzzle, work, cand, events)) break;
    }
    return { placement: null, events, cand };
}

// 理屈だけで最後まで解けるか（解けたら、その盤）
export function solveByLogic(puzzle, grid = puzzle.givens) {
    const geo = geometry(puzzle.size);
    const work = grid.slice();
    const cand = candidatesOf(geo, work);
    for (let guard = 0; guard < 1000; guard++) {
        const placement = findPlacement(geo, work, cand);
        if (placement) {
            place(geo, work, cand, placement.cell, placement.value);
            continue;
        }
        if (work.every(Boolean)) return work;
        if (!pruneByInequalities(puzzle, work, cand)) return null;
    }
    return null;
}

// ---------- 問題を作る ----------

// ラテン方陣をでたらめに作る（行ごとに、候補をシャッフルして深さ優先で埋める）
export function randomLatinSquare(size, random) {
    const geo = geometry(size);
    const cells = new Array(geo.n).fill(0);
    const rowMask = new Int32Array(size);
    const colMask = new Int32Array(size);
    const fill = (i) => {
        if (i === geo.n) return true;
        const r = Math.floor(i / size);
        const c = i % size;
        const digits = shuffle(digitsOf(geo.full & ~(rowMask[r] | colMask[c])), random);
        for (const d of digits) {
            cells[i] = d;
            rowMask[r] |= bitOf(d);
            colMask[c] |= bitOf(d);
            if (fill(i + 1)) return true;
            rowMask[r] &= ~bitOf(d);
            colMask[c] &= ~bitOf(d);
        }
        cells[i] = 0;
        return false;
    };
    fill(0);
    return cells;
}

// 隣りあうマスの組（右と下）
export function neighborPairs(size) {
    const pairs = [];
    for (let i = 0; i < size * size; i++) {
        if (i % size < size - 1) pairs.push([i, i + 1]);
        if (i + size < size * size) pairs.push([i, i + size]);
    }
    return pairs;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size } = spec;
    const random = createRandom(((Number(seed) || 0) ^ (size * 0x9E3779B1)) >>> 0);
    const answer = randomLatinSquare(size, random);
    // 全部の不等号と数字がある問題から、理屈で解けるまま、1つずつ外していく
    const allLt = neighborPairs(size).map(([a, b]) => (answer[a] < answer[b] ? [a, b] : [b, a]));
    const puzzle = { size, givens: answer.slice(), lt: allLt.slice() };
    const givenClues = shuffle(Array.from({ length: size * size }, (_, i) => ({ kind: 'given', index: i })), random);
    const ltClues = shuffle(allLt.map((pair, index) => ({ kind: 'lt', index, pair })), random);
    const order = spec.givensFirst ? [...givenClues, ...ltClues] : shuffle([...givenClues, ...ltClues], random);
    const removedLt = new Set();
    for (const clue of order) {
        if (clue.kind === 'given') {
            const keep = puzzle.givens[clue.index];
            puzzle.givens[clue.index] = 0;
            if (!solveByLogic(puzzle)) puzzle.givens[clue.index] = keep;
        } else {
            removedLt.add(clue.index);
            const trial = { size, givens: puzzle.givens, lt: allLt.filter((_, i) => !removedLt.has(i)) };
            if (!solveByLogic(trial)) removedLt.delete(clue.index);
            else puzzle.lt = trial.lt;
        }
    }
    return { size, givens: puzzle.givens.slice(), lt: puzzle.lt.map(([a, b]) => [a, b]) };
}

// 赤くなった理由を1つ、盤の下に出す短い文にする（理由がなければ空の文字列）。grid は、盤の数字
export function errorReason(puzzle, grid) {
    const twice = (cells) => {
        const seen = new Set();
        for (const cell of cells) {
            const d = grid[cell];
            if (!d) continue;
            if (seen.has(d)) return d;
            seen.add(d);
        }
        return 0;
    };
    for (const unit of geometry(puzzle.size).units) {
        const d = twice(unit.cells);
        if (d) return `同じ${unit.kind === 'row' ? '行' : '列'}に ${d} が2つあります`;
    }
    const broken = violations(puzzle, grid)[0];
    if (!broken) return '';
    const [a, b] = broken;
    return `不等号に合いません：上から${Math.floor(a / puzzle.size) + 1}行目の ${grid[a]} は、${directionName(puzzle.size, a, b)}の ${grid[b]} より小さいマスです`;
}
