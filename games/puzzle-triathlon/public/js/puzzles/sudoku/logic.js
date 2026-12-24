// games/sudoku からコピーしたファイル。ここでは直さず、games/sudoku で直してから同期する
/**
 * 数独のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * 問題：{ size, boxWidth, boxHeight, givens: [0|1..size …] }（最初からある数字。0 は空き。左上から行ごと）
 * 状態：{ values: [0|1..size …], notes: [ビット …] }（values は書いた数字で、最初からある数字のマスは 0 のまま。notes はメモの数字（1 << 数字））
 * 入力：{ type: 'set', cell, value }（数字を書く。value 0 で消す。どちらもそのマスのメモは消える）
 *       { type: 'note', cell, value }（メモの数字を付け外しする。数字を書いたマスには付けない）
 *
 * 盤の種類（ふつうの問題には項目を付けない）
 *   variant: 'diagonal'（対角線）：2本の対角線にも、同じ数字が1つずつ
 *   variant: 'jigsaw'（ジグソー）：ブロックの代わりに、形の違う組。regions はマスごとの組の番号（0〜size-1）
 *   variant: 'greater'（大小）：ブロックの中のとなり合う2マスに、大小の印。signs は [大きいマス, 小さいマス] の一覧
 *   variant: 'arrow'（矢印の合計）：丸のマスの数字は、矢印が通るマスの数字の合計。arrows は [丸のマス, 通るマス…] の一覧
 * どの種類を作るかはシードで決まる（variantSeed）。2^40 より小さいシードは、ふつうの問題
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const VARIANTS = ['standard', 'diagonal', 'jigsaw', 'greater', 'arrow'];
// シードの置き場：ふだんの乱数のシード（2^32 未満）とは重ならない所。乱数に使うのは下の32ビットだけ
const VARIANT_BASE = { diagonal: 2 ** 40, jigsaw: 2 ** 41, greater: 2 ** 42, arrow: 2 ** 43 };
export const variantSeed = (variant, seed) => (VARIANT_BASE[variant] ?? 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (seed >= VARIANT_BASE.arrow ? 'arrow' : seed >= VARIANT_BASE.greater ? 'greater' : seed >= VARIANT_BASE.jigsaw ? 'jigsaw' : seed >= VARIANT_BASE.diagonal ? 'diagonal' : 'standard');

// 難しさごとの大きさと作り方（level 1：一つに決まるマスを探すだけで解ける。level 2：候補をしぼる理屈も使う）
export const SPECS = {
    easy: { size: 6, boxWidth: 3, boxHeight: 2, level: 1, minGivens: 0 },
    normal: { size: 9, boxWidth: 3, boxHeight: 3, level: 1, minGivens: 30 },
    hard: { size: 9, boxWidth: 3, boxHeight: 3, level: 2, minGivens: 0, needsLevel2: true }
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

// ---------- 盤の形（行・列・ブロック・対角線） ----------

const geometryCache = new Map();
export function geometry(puzzle) {
    const { size, boxWidth, boxHeight, variant, regions } = puzzle;
    const key = `${size}:${boxWidth}:${boxHeight}:${variant ?? ''}:${regions ? regions.join('') : ''}`;
    if (geometryCache.has(key)) return geometryCache.get(key);
    const n = size * size;
    const units = []; // { kind: 'row'|'col'|'box'|'diag', index, cells }（ジグソーの組も 'box'）
    for (let r = 0; r < size; r++) units.push({ kind: 'row', index: r, cells: Array.from({ length: size }, (_, c) => r * size + c) });
    for (let c = 0; c < size; c++) units.push({ kind: 'col', index: c, cells: Array.from({ length: size }, (_, r) => r * size + c) });
    const boxOf = regions
        ? (cell) => regions[cell]
        : (cell) => Math.floor(Math.floor(cell / size) / boxHeight) * (size / boxWidth) + Math.floor((cell % size) / boxWidth);
    for (let b = 0; b < size; b++) {
        const cells = [];
        for (let i = 0; i < n; i++) if (boxOf(i) === b) cells.push(i);
        units.push({ kind: 'box', index: b, cells });
    }
    if (variant === 'diagonal') {
        units.push({ kind: 'diag', index: 0, cells: Array.from({ length: size }, (_, i) => i * size + i) });
        units.push({ kind: 'diag', index: 1, cells: Array.from({ length: size }, (_, i) => i * size + size - 1 - i) });
    }
    const unitsOf = Array.from({ length: n }, (_, i) => {
        const list = [Math.floor(i / size), size + (i % size), 2 * size + boxOf(i)];
        for (let u = 3 * size; u < units.length; u++) if (units[u].cells.includes(i)) list.push(u);
        return list;
    });
    const peers = Array.from({ length: n }, (_, i) => {
        const set = new Set();
        unitsOf[i].forEach(u => units[u].cells.forEach(cell => { if (cell !== i) set.add(cell); }));
        return [...set];
    });
    const geo = { size, n, full: ((1 << (size + 1)) - 2), units, unitsOf, peers, boxOf };
    if (geometryCache.size > 40) geometryCache.delete(geometryCache.keys().next().value);
    geometryCache.set(key, geo);
    return geo;
}

// 最初からある数字と書いた数字を合わせた盤
export const filledGrid = (puzzle, values) => puzzle.givens.map((g, i) => g || values[i] || 0);

// ---------- 大小・矢印の決まり ----------

const lowOf = (mask) => 31 - Math.clz32(mask & -mask);
const highOf = (mask) => 31 - Math.clz32(mask);
export const hasExtra = (puzzle) => Boolean(puzzle.signs || puzzle.arrows);

// 大小の印と矢印の合計から、候補をしぼれなくなるまでしぼる。1つでも減れば true
export function restrict(puzzle, geo, grid, cand) {
    if (!hasExtra(puzzle)) return false;
    const maskOf = (i) => (grid[i] ? bitOf(grid[i]) : cand[i]);
    let changed = false;
    const keep = (i, mask) => {
        if (grid[i] || (cand[i] & mask) === cand[i]) return false;
        cand[i] &= mask;
        changed = true;
        return true;
    };
    for (let again = true; again;) {
        again = false;
        for (const [big, small] of puzzle.signs ?? []) {
            const a = maskOf(big);
            const b = maskOf(small);
            if (!a || !b) continue;
            // 大きい側は、小さい側のいちばん小さい数より大きい。小さい側はその逆
            if (keep(big, ~((2 << lowOf(b)) - 1))) again = true;
            if (keep(small, (1 << highOf(a)) - 1)) again = true;
        }
        for (const cells of puzzle.arrows ?? []) {
            // 合計が合う組み合わせを全部試し（同じ行・列・ブロックのマスは違う数字）、出てきた数字だけ残す
            const [head, ...path] = cells;
            const support = cells.map(() => 0);
            const picked = [];
            const masks = path.map(maskOf);
            const walk = (k, sum) => {
                if (k === path.length) {
                    if (sum > geo.size || !(maskOf(head) & bitOf(sum))) return;
                    if (path.some((cell, j) => picked[j] === sum && geo.peers[head].includes(cell))) return;
                    support[0] |= bitOf(sum);
                    picked.forEach((d, j) => { support[j + 1] |= bitOf(d); });
                    return;
                }
                for (let mask = masks[k]; mask; mask &= mask - 1) {
                    const d = lowOf(mask);
                    if (sum + d > geo.size) break;
                    if (path.some((cell, j) => j < k && picked[j] === d && geo.peers[path[k]].includes(cell))) continue;
                    picked[k] = d;
                    walk(k + 1, sum + d);
                }
            };
            walk(0, 0);
            cells.forEach((cell, i) => { if (keep(cell, support[i])) again = true; });
        }
    }
    return changed;
}

// 書いた数字が大小・矢印の決まりに反しているマス
export function extraClashes(puzzle, grid) {
    const clash = [];
    for (const [big, small] of puzzle.signs ?? []) if (grid[big] && grid[small] && grid[big] <= grid[small]) clash.push(big, small);
    for (const cells of puzzle.arrows ?? []) {
        const [head, ...path] = cells;
        if (cells.every(cell => grid[cell]) && path.reduce((sum, cell) => sum + grid[cell], 0) !== grid[head]) clash.push(...cells);
    }
    return clash;
}

// 大小・矢印の盤の解の数え上げ：マスを1つ決めるたびに、候補をしぼり直す
function countWithExtra(puzzle, geo, grid, limit) {
    let count = 0;
    let first = null;
    if (extraClashes(puzzle, grid).length || geo.units.some(u => {
        const digits = u.cells.map(c => grid[c]).filter(Boolean);
        return new Set(digits).size !== digits.length;
    })) return { count, grid: first };
    const search = (cells, cand) => {
        restrict(puzzle, geo, cells, cand);
        let best = -1;
        for (let i = 0; i < geo.n; i++) {
            if (cells[i]) continue;
            if (!cand[i]) return false;
            if (best < 0 || bitCount(cand[i]) < bitCount(cand[best])) best = i;
        }
        if (best < 0) {
            if (extraClashes(puzzle, cells).length) return false;
            count++;
            first ??= cells.slice();
            return count >= limit;
        }
        for (let mask = cand[best]; mask; mask &= mask - 1) {
            const nextCells = cells.slice();
            const nextCand = cand.slice();
            place(geo, nextCells, nextCand, best, lowestDigit(mask));
            if (search(nextCells, nextCand)) return true;
        }
        return false;
    };
    search(grid.slice(), candidatesOf(geo, grid));
    return { count, grid: first };
}

// ---------- 解の数え上げ ----------

// 解の数（limit まで）と、1つ目の解（数字の盤）
export function countSolutions(puzzle, limit = 2, grid = puzzle.givens) {
    const geo = geometry(puzzle);
    if (hasExtra(puzzle)) return countWithExtra(puzzle, geo, grid, limit);
    const { size, n, full } = geo;
    const cells = grid.slice();
    const used = new Int32Array(geo.units.length); // まとまりごとの、使った数字
    const usedAt = (i) => {
        let mask = 0;
        for (const u of geo.unitsOf[i]) mask |= used[u];
        return mask;
    };
    for (let i = 0; i < n; i++) {
        const d = cells[i];
        if (!d) continue;
        const bit = bitOf(d);
        if (usedAt(i) & bit) return { count: 0, grid: null };
        for (const u of geo.unitsOf[i]) used[u] |= bit;
    }
    let count = 0;
    let first = null;
    const search = () => {
        // 候補がいちばん少ない空きマスから
        let best = -1;
        let bestMask = 0;
        let bestCount = size + 1;
        for (let i = 0; i < n; i++) {
            if (cells[i]) continue;
            const mask = full & ~usedAt(i);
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
        for (let mask = bestMask; mask; mask &= mask - 1) {
            const d = lowestDigit(mask);
            const bit = bitOf(d);
            cells[best] = d;
            for (const u of geo.unitsOf[best]) used[u] |= bit;
            const stop = search();
            for (const u of geo.unitsOf[best]) used[u] &= ~bit;
            cells[best] = 0;
            if (stop) return true;
        }
        return false;
    };
    search();
    return { count, grid: first };
}

// ---------- 理屈で解く（問題の難しさの確かめとヒント） ----------

// 盤から、各空きマスの候補（ビット）を求める
export function candidatesOf(geo, grid) {
    return grid.map((d, i) => {
        if (d) return 0;
        let used = 0;
        for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
        return geo.full & ~used;
    });
}

// 一つに決まるマスを探す：そのマスに入る数字が1つだけ（naked）か、まとまり（行・列・ブロック）の中でその数字が入るマスが1つだけ（hidden）
export function findPlacement(geo, grid, cand) {
    for (let i = 0; i < geo.n; i++) {
        if (!grid[i] && cand[i] && !(cand[i] & (cand[i] - 1))) return { kind: 'naked', cell: i, value: lowestDigit(cand[i]) };
    }
    for (const unit of geo.units) {
        let placed = 0;
        unit.cells.forEach(cell => { if (grid[cell]) placed |= bitOf(grid[cell]); });
        for (let d = 1; d <= geo.size; d++) {
            const bit = bitOf(d);
            if (placed & bit) continue;
            let only = -1;
            let count = 0;
            for (const cell of unit.cells) {
                if (!grid[cell] && (cand[cell] & bit)) {
                    only = cell;
                    if (++count > 1) break;
                }
            }
            if (count === 1) return { kind: 'hidden', cell: only, value: d, unit };
        }
    }
    return null;
}

export function place(geo, grid, cand, cell, value) {
    grid[cell] = value;
    cand[cell] = 0;
    const bit = bitOf(value);
    for (const p of geo.peers[cell]) cand[p] &= ~bit;
}

// 候補をしぼる理屈（ブロックと行・列の重なり、2つの数字の組）。1つでもしぼれたら true
export function eliminate(geo, grid, cand) {
    let changed = false;
    const remove = (cells, mask, keep) => {
        for (const cell of cells) {
            if (keep.includes(cell) || grid[cell] || !(cand[cell] & mask)) continue;
            cand[cell] &= ~mask;
            changed = true;
        }
    };
    const boxes = geo.units.filter(u => u.kind === 'box');
    const lines = geo.units.filter(u => u.kind !== 'box');
    for (let d = 1; d <= geo.size; d++) {
        const bit = bitOf(d);
        // ブロックの中で、その数字の候補が1つの行（列）にそろっていれば、その行（列）のほかのマスから消す
        for (const box of boxes) {
            const spots = box.cells.filter(cell => !grid[cell] && (cand[cell] & bit));
            if (spots.length < 2) continue;
            for (const line of lines) {
                if (spots.every(cell => line.cells.includes(cell))) remove(line.cells, bit, spots);
            }
        }
        // 行（列）の中で、その数字の候補が1つのブロックにそろっていれば、そのブロックのほかのマスから消す
        for (const line of lines) {
            const spots = line.cells.filter(cell => !grid[cell] && (cand[cell] & bit));
            if (spots.length < 2) continue;
            const box = geo.boxOf(spots[0]);
            if (spots.every(cell => geo.boxOf(cell) === box)) remove(boxes[box].cells, bit, spots);
        }
    }
    // 同じまとまりの2マスの候補が、同じ2つの数字だけなら、まとまりのほかのマスからその2つを消す
    for (const unit of geo.units) {
        const pairs = unit.cells.filter(cell => !grid[cell] && bitCount(cand[cell]) === 2);
        for (let a = 0; a < pairs.length; a++) {
            for (let b = a + 1; b < pairs.length; b++) {
                if (cand[pairs[a]] === cand[pairs[b]]) remove(unit.cells, cand[pairs[a]], [pairs[a], pairs[b]]);
            }
        }
    }
    return changed;
}

// ---------- ヒントの理由 ----------
// eliminate と同じ理屈を、1つずつ、根拠と一緒に取り出す（問題作りと難しさの確かめは、上の eliminate を使う）

const spotsOf = (grid, cand, unit, bit) => unit.cells.filter(cell => !grid[cell] && (cand[cell] & bit));
const removals = (grid, cand, cells, mask, keep) => cells.filter(cell => !keep.includes(cell) && !grid[cell] && (cand[cell] & mask));

// 今の候補に対して、しぼり方が成り立つなら { spots（根拠のマス）, removed, mask }、成り立たなければ null
export function applyStep(geo, grid, cand, step) {
    let spots;
    let target;
    let mask = bitOf(step.digit ?? 0);
    if (step.kind === 'pair') {
        mask = step.mask;
        spots = step.cells;
        if (!spots.every(cell => !grid[cell] && bitCount(cand[cell]) === 2 && cand[cell] === mask)) return null;
        target = step.unit.cells;
    } else {
        spots = spotsOf(grid, cand, step.unit, mask);
        if (!spots.length || !spots.every(cell => step.into.cells.includes(cell))) return null;
        target = step.into.cells;
    }
    const removed = removals(grid, cand, target, mask, spots);
    if (!removed.length) return null;
    for (const cell of removed) cand[cell] &= ~mask;
    return { spots, removed, mask };
}

// 今の候補から、1つでも候補が減るしぼり方を1つ（なければ null）。候補は、しぼったあとに書き替える
export function nextElimination(geo, grid, cand) {
    const boxes = geo.units.filter(u => u.kind === 'box');
    const lines = geo.units.filter(u => u.kind !== 'box');
    const tryStep = (step) => {
        const found = applyStep(geo, grid, cand, step);
        return found && { ...step, ...found };
    };
    for (let digit = 1; digit <= geo.size; digit++) {
        const bit = bitOf(digit);
        // ブロックの中で、1つの行（列）にそろっている
        for (const unit of boxes) {
            if (spotsOf(grid, cand, unit, bit).length < 2) continue;
            for (const into of lines) {
                const step = tryStep({ kind: 'pointing', digit, unit, into });
                if (step) return step;
            }
        }
        // 行（列）の中で、1つのブロックにそろっている
        for (const unit of lines) {
            const spots = spotsOf(grid, cand, unit, bit);
            if (spots.length < 2) continue;
            const step = tryStep({ kind: 'claiming', digit, unit, into: boxes[geo.boxOf(spots[0])] });
            if (step) return step;
        }
    }
    for (const unit of geo.units) {
        const pairs = unit.cells.filter(cell => !grid[cell] && bitCount(cand[cell]) === 2);
        for (let a = 0; a < pairs.length; a++) {
            for (let b = a + 1; b < pairs.length; b++) {
                if (cand[pairs[a]] !== cand[pairs[b]]) continue;
                const step = tryStep({ kind: 'pair', unit, cells: [pairs[a], pairs[b]], mask: cand[pairs[a]] });
                if (step) return step;
            }
        }
    }
    return null;
}

// まとまりの中で、その数字が入るマスが1つだけの所を、kinds の順に探す
export function findHidden(geo, grid, cand, kinds = ['box', 'row', 'col', 'diag']) {
    for (const kind of kinds) {
        for (const unit of geo.units) {
            if (unit.kind !== kind) continue;
            for (let value = 1; value <= geo.size; value++) {
                if (unit.cells.some(cell => grid[cell] === value)) continue;
                const spots = spotsOf(grid, cand, unit, bitOf(value));
                if (spots.length === 1) return { kind: 'hidden', cell: spots[0], value, unit };
            }
        }
    }
    return null;
}

// 理屈だけで最後まで解けるか（解ければ、解は1つに決まっている）
export function solvableByLogic(puzzle, level, grid = puzzle.givens) {
    const geo = geometry(puzzle);
    const cells = grid.slice();
    const cand = candidatesOf(geo, cells);
    let empty = cells.filter(d => !d).length;
    while (empty) {
        restrict(puzzle, geo, cells, cand);
        const step = findPlacement(geo, cells, cand);
        if (step) {
            place(geo, cells, cand, step.cell, step.value);
            empty--;
            continue;
        }
        if (level < 2 || !eliminate(geo, cells, cand)) return false;
    }
    return true;
}

// ---------- 問題を作る ----------

// ルールに合う、数字で埋まった盤（でたらめな順に数字を試す）
function fullGrid(puzzle, random) {
    const geo = geometry(puzzle);
    const grid = new Array(geo.n).fill(0);
    const digits = Array.from({ length: geo.size }, (_, i) => i + 1);
    const fill = (i) => {
        if (i === geo.n) return true;
        let used = 0;
        for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
        for (const d of shuffle(digits.slice(), random)) {
            if (used & bitOf(d)) continue;
            grid[i] = d;
            if (fill(i + 1)) return true;
        }
        grid[i] = 0;
        return false;
    };
    fill(0);
    return grid;
}

// 埋まった盤に合う大小の印：ブロックの中で、たて・よこにとなり合う全部の組
function signsOf(geo, full) {
    const signs = [];
    const add = (a, b) => { if (geo.boxOf(a) === geo.boxOf(b)) signs.push(full[a] > full[b] ? [a, b] : [b, a]); };
    for (let i = 0; i < geo.n; i++) {
        if (i % geo.size < geo.size - 1) add(i, i + 1);
        if (i + geo.size < geo.n) add(i, i + geo.size);
    }
    return signs;
}

// 埋まった盤に合う矢印：丸のマスから、となり（ななめも）へ2〜3マス。矢印どうしは重ならない
function arrowsOf(geo, full, random) {
    const { size, n } = geo;
    const used = new Set();
    const arrows = [];
    const around = (i) => [-1, 0, 1].flatMap(dr => [-1, 0, 1].map(dc => [Math.floor(i / size) + dr, (i % size) + dc]))
        .filter(([r, c]) => r >= 0 && c >= 0 && r < size && c < size).map(([r, c]) => r * size + c).filter(j => j !== i);
    const want = size === 9 ? 10 : 5;
    for (const head of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
        if (arrows.length >= want) break;
        if (used.has(head) || full[head] < 3) continue;
        let tries = 0;
        const grow = (path, rest) => {
            if (++tries > 60) return null;
            if (!rest) return path.length >= 2 ? path : null;
            if (path.length >= 3) return null;
            const from = path.at(-1) ?? head;
            for (const next of shuffle(around(from), random)) {
                if (next === head || used.has(next) || path.includes(next) || full[next] > rest) continue;
                const found = grow([...path, next], rest - full[next]);
                if (found) return found;
            }
            return null;
        };
        const path = grow([], full[head]);
        if (!path) continue;
        [head, ...path].forEach(cell => used.add(cell));
        arrows.push([head, ...path]);
    }
    return arrows;
}

// 大小・矢印で最初から出す数字の下限（少なくしすぎると長くなり、多いと印が要らなくなる）
const EXTRA_MIN_GIVENS = { greater: { easy: 0, normal: 18, hard: 0 }, arrow: { easy: 0, normal: 24, hard: 0 } };

function generateExtra(variant, difficulty, spec, random) {
    const base = { size: spec.size, boxWidth: spec.boxWidth, boxHeight: spec.boxHeight };
    const geo = geometry(base);
    const full = fullGrid(base, random);
    const extra = variant === 'greater' ? { signs: signsOf(geo, full) } : { arrows: arrowsOf(geo, full, random) };
    return dig({ ...base, variant, ...extra }, { ...spec, minGivens: EXTRA_MIN_GIVENS[variant][difficulty] }, full.slice(), random);
}

// 埋まった盤から、点対称の組で数字を抜いていく。抜いても理屈で解ける間だけ抜く（解は1つのまま）
function dig(base, spec, givens, random) {
    const n = givens.length;
    let count = n;
    const order = shuffle(Array.from({ length: Math.ceil(n / 2) }, (_, i) => i), random);
    for (const cell of order) {
        const mirror = n - 1 - cell;
        const removing = cell === mirror ? 1 : 2;
        if (count - removing < spec.minGivens) continue;
        const saved = [givens[cell], givens[mirror]];
        givens[cell] = 0;
        givens[mirror] = 0;
        if (solvableByLogic({ ...base, givens }, spec.level, givens)) count -= removing;
        else [givens[cell], givens[mirror]] = saved;
    }
    return { ...base, givens };
}

// ---------- 対角線・ジグソー ----------

// 組の形：四角いブロックから始めて、となり合う2つの組がマスを1つずつ交換する（どちらの組もつながったままのときだけ）
function jigsawRegions({ size, boxWidth, boxHeight }, random) {
    const n = size * size;
    const regions = Array.from({ length: n }, (_, i) => Math.floor(Math.floor(i / size) / boxHeight) * (size / boxWidth) + Math.floor((i % size) / boxWidth));
    const around = (i) => [i - size, i + size, i % size ? i - 1 : -1, i % size < size - 1 ? i + 1 : -1].filter(j => j >= 0 && j < n);
    const connected = (region) => {
        const seen = new Set([regions.indexOf(region)]);
        for (const cell of seen) for (const next of around(cell)) if (regions[next] === region) seen.add(next);
        return seen.size === size;
    };
    for (let step = 0, swaps = 0; step < 3000 && swaps < size * 8; step++) {
        const a = randomInt(random, n);
        const from = regions[a];
        const others = around(a).filter(j => regions[j] !== from);
        if (!others.length) continue;
        const to = regions[others[randomInt(random, others.length)]];
        const back = [];
        for (let j = 0; j < n; j++) if (regions[j] === to && around(j).some(k => k !== a && regions[k] === from)) back.push(j);
        if (!back.length) continue;
        const b = back[randomInt(random, back.length)];
        regions[a] = to;
        regions[b] = from;
        if (connected(from) && connected(to)) swaps++;
        else {
            regions[a] = from;
            regions[b] = to;
        }
    }
    return regions;
}

// 対角線・ジグソーの埋まった盤。候補の少ないマスから埋め、節の数が limit を超えたらあきらめる（null）
function limitedGrid(puzzle, random, limit = 3000) {
    const geo = geometry(puzzle);
    const grid = new Array(geo.n).fill(0);
    let nodes = 0;
    const fill = () => {
        if (++nodes > limit) return false;
        let best = -1;
        let bestMask = 0;
        let bestCount = geo.size + 1;
        for (let i = 0; i < geo.n && bestCount > 1; i++) {
            if (grid[i]) continue;
            let used = 0;
            for (const p of geo.peers[i]) if (grid[p]) used |= bitOf(grid[p]);
            const mask = geo.full & ~used;
            const count = bitCount(mask);
            if (count < bestCount) [best, bestMask, bestCount] = [i, mask, count];
        }
        if (best < 0) return true;
        for (const d of shuffle(digitsOf(bestMask), random)) {
            grid[best] = d;
            if (fill()) return true;
            grid[best] = 0;
        }
        return false;
    };
    return fill() ? grid : null;
}

const VARIANT_GRIDS = 500; // 盤を作り直す回数の上限（ふつうは数回で作れる）
const VARIANT_DIGS = 8;    // むずかしい問題になるまで抜き直す回数の上限

function generateVariant(variant, spec, random) {
    const shape = { size: spec.size, boxWidth: spec.boxWidth, boxHeight: spec.boxHeight };
    let puzzle = null;
    let digs = 0;
    for (let attempt = 0; attempt < VARIANT_GRIDS && digs < VARIANT_DIGS; attempt++) {
        const base = { ...shape, variant, ...(variant === 'jigsaw' ? { regions: jigsawRegions(shape, random) } : {}) };
        const full = limitedGrid(base, random);
        if (!full) continue;
        digs++;
        puzzle = dig(base, spec, full, random);
        if (!spec.needsLevel2 || !solvableByLogic(puzzle, 1)) break;
    }
    return puzzle;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(seed);
    const variant = variantOfSeed(seed);
    if (variant === 'greater' || variant === 'arrow') return generateExtra(variant, SPECS[difficulty] ? difficulty : 'normal', spec, random);
    if (variant !== 'standard') return generateVariant(variant, spec, random);
    const base = { size: spec.size, boxWidth: spec.boxWidth, boxHeight: spec.boxHeight };
    let puzzle = null;
    for (let attempt = 0; attempt < 60; attempt++) {
        puzzle = dig(base, spec, fullGrid(base, random), random);
        // むずかしいは、一つに決まるマスを探すだけでは解けない問題にする
        if (!spec.needsLevel2 || !solvableByLogic(puzzle, 1)) break;
    }
    return puzzle;
}
