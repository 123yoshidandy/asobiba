/**
 * 計算ナンプレ（カルクドク）の問題の作り方と解き方（DOM に触れない）
 *
 * 問題 puzzle: { size, cages: [{ cells: [マスの番号…], op, target }] }
 *   size   盤の大きさ N（N×N のマスに 1〜N を入れる）。マスの番号は 0 〜 N*N-1（上の行から、左から）
 *   cages  盤を分ける「枠」。すべてのマスが、ちょうど1つの枠に入る
 *     op      '=' 1マスの枠（目標の数がそのまま入る）／'+' 合計／'×' 積／'−' 差（2マス。大きいほう引く小さいほう）／'÷' 商（2マス。大きいほう割る小さいほう）
 *     target  目標の数
 *   枠の中で同じ数字を使ってもよい（同じ行・列でないマスどうしなら）
 * 状態 state: { values: [N*N の数字（0 は空き）], notes: [N*N のメモ（ビット 1<<d が d の候補）] }
 * 入力 input: { type: 'set', cell, value（0 で消す） } か { type: 'note', cell, value }
 * 解は必ず1つ（countSolutions で確かめる）
 *
 * 盤の種類（ふつうの問題には項目を付けない）
 *   variant: 'noop'（記号なし）：2マス以上の枠は op が '?' で、目標の数だけを出す。+ × −（2マス）÷（2マス）のどれかが目標になればよい
 * どの種類を作るかはシードで決まる（variantSeed）。2^40 より小さいシードは、ふつうの問題
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const OPS = ['=', '+', '−', '×', '÷'];
export const HIDDEN_OP = '?';
export const VARIANTS = ['standard', 'noop'];
// シードの置き場：ふだんの乱数のシード（2^32 未満）とは重ならない所。乱数に使うのは下の32ビットだけ
const NOOP_BASE = 2 ** 40;
export const variantSeed = (variant, seed) => (variant === 'noop' ? NOOP_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (seed >= NOOP_BASE ? 'noop' : 'standard');

// 難しさごとの作り方
//   size       盤の大きさ
//   sizes      枠の大きさ（マスの数）の重み { マス数: 重み }
//   ops        2マスの枠の演算の重み。3マス以上は '+' と '×' だけ（plus / times の重み）
//   attempts   枠の分け方を作り直す回数の上限（それでも解が1つにならなければ、足りない分を1マスの枠で補う）
export const SPECS = {
    easy: { size: 4, sizes: { 1: 5, 2: 5, 3: 1 }, pair: { '+': 6, '−': 3, '×': 0, '÷': 0 }, triple: { '+': 1, '×': 0 }, attempts: 200 },
    normal: { size: 5, sizes: { 1: 1, 2: 5, 3: 4, 4: 1 }, pair: { '+': 3, '−': 3, '×': 3, '÷': 2 }, triple: { '+': 3, '×': 2 }, attempts: 400 },
    hard: { size: 6, sizes: { 1: 1, 2: 4, 3: 4, 4: 3 }, pair: { '+': 2, '−': 3, '×': 3, '÷': 3 }, triple: { '+': 2, '×': 3 }, attempts: 600 }
};

export const bitOf = (d) => 1 << d;
const popcount = (x) => { let n = 0; for (; x; x &= x - 1) n++; return n; };

const rowOf = (size, cell) => Math.floor(cell / size);
const colOf = (size, cell) => cell % size;

// 枠の演算の結果（値の配列から目標の数。ならなければ null）
export function evaluate(op, values) {
    if (op === '=') return values.length === 1 ? values[0] : null;
    if (op === '+') return values.reduce((s, v) => s + v, 0);
    if (op === '×') return values.reduce((s, v) => s * v, 1);
    if (values.length !== 2) return null;
    const hi = Math.max(...values);
    const lo = Math.min(...values);
    if (op === '−') return hi - lo;
    if (op === '÷') return hi % lo === 0 ? hi / lo : null;
    return null;
}

// 数字の並びが、枠の目標になるか（記号なしの枠は、どれかの計算で目標になればよい）
export const meets = (cage, values) => (cage.op === HIDDEN_OP
    ? ['+', '×', '−', '÷'].some(op => evaluate(op, values) === cage.target)
    : evaluate(cage.op, values) === cage.target);

// 枠の目標の見出し（盤に書く文字。1マスの枠と記号なしの枠は数字だけ）
export const cageLabel = (cage) => (cage.op === '=' || cage.op === HIDDEN_OP ? String(cage.target) : `${cage.target}${cage.op}`);

export const OP_NAMES = { '=': 'そのまま', '+': '足し算', '−': '引き算', '×': '掛け算', '÷': '割り算', '?': '記号なし' };

// ---- 盤の形 -------------------------------------------------------------------------------

// マス → 枠の番号
export function cageIndex(puzzle) {
    const owner = new Array(puzzle.size * puzzle.size).fill(-1);
    puzzle.cages.forEach((cage, k) => cage.cells.forEach(c => { owner[c] = k; }));
    return owner;
}

// 枠の「入る数字の組」の表（行・列の重なりを除いたもの）。同じ枠で同じ行・列のマスは、同じ数字にならない
// 戻り値: tuples[k] = 数字の配列（cage.cells と同じ順）の一覧
function cageTuples(size, cage) {
    const cells = cage.cells;
    const result = [];
    const current = new Array(cells.length);
    const walk = (i) => {
        if (i === cells.length) {
            if (meets(cage, current)) result.push(current.slice());
            return;
        }
        for (let v = 1; v <= size; v++) {
            let ok = true;
            for (let j = 0; j < i && ok; j++) {
                if (current[j] === v && (rowOf(size, cells[j]) === rowOf(size, cells[i]) || colOf(size, cells[j]) === colOf(size, cells[i]))) ok = false;
            }
            if (!ok) continue;
            current[i] = v;
            walk(i + 1);
        }
    };
    walk(0);
    return result;
}

const prepareCache = new WeakMap();
export function prepare(puzzle) {
    let prepared = prepareCache.get(puzzle);
    if (!prepared) {
        prepared = { size: puzzle.size, cages: puzzle.cages.map(cage => ({ cells: cage.cells, tuples: cageTuples(puzzle.size, cage) })) };
        prepareCache.set(puzzle, prepared);
    }
    return prepared;
}

// ---- 候補の絞り込み ----------------------------------------------------------------------

// いまの盤（grid: 0 は空き）で、空きマスごとの候補（ビット）。矛盾があれば null
// 枠ごとに、書いた数字と行・列の数字に合う組だけを残し、その組に出てくる数字を、そのマスの候補にする
export function domains(puzzle, grid) {
    const { size, cages } = prepare(puzzle);
    const n = size * size;
    const rowUsed = new Array(size).fill(0);
    const colUsed = new Array(size).fill(0);
    for (let i = 0; i < n; i++) {
        if (grid[i]) {
            rowUsed[rowOf(size, i)] |= bitOf(grid[i]);
            colUsed[colOf(size, i)] |= bitOf(grid[i]);
        }
    }
    const result = new Array(n).fill(0);
    for (const cage of cages) {
        const { cells, tuples } = cage;
        const seen = new Array(cells.length).fill(0);
        let any = false;
        for (const tuple of tuples) {
            let ok = true;
            for (let i = 0; i < cells.length && ok; i++) {
                const cell = cells[i];
                const v = tuple[i];
                if (grid[cell]) ok = grid[cell] === v;
                else ok = !(rowUsed[rowOf(size, cell)] & bitOf(v)) && !(colUsed[colOf(size, cell)] & bitOf(v));
            }
            if (!ok) continue;
            any = true;
            for (let i = 0; i < cells.length; i++) seen[i] |= bitOf(tuple[i]);
        }
        if (!any) return null;
        cells.forEach((cell, i) => { if (!grid[cell]) result[cell] = seen[i]; });
    }
    return result;
}

// ---- 解く ---------------------------------------------------------------------------------

// 解を limit 個まで数える。戻り値: { count, grid（1つ目の解。なければ null）, grid2（2つ目の解。なければ null） }
export function countSolutions(puzzle, limit = 2, start = null) {
    const { size } = prepare(puzzle);
    const n = size * size;
    const grid = start ? start.slice() : new Array(n).fill(0);
    let count = 0;
    let first = null;
    let second = null;
    const search = () => {
        const dom = domains(puzzle, grid);
        if (!dom) return;
        let best = -1;
        let bestCount = 99;
        for (let i = 0; i < n; i++) {
            if (grid[i]) continue;
            const c = popcount(dom[i]);
            if (c === 0) return;
            if (c < bestCount) { best = i; bestCount = c; if (c === 1) break; }
        }
        if (best < 0) {
            count++;
            if (count === 1) first = grid.slice();
            else if (count === 2) second = grid.slice();
            return;
        }
        for (let v = 1; v <= size; v++) {
            if (!(dom[best] & bitOf(v))) continue;
            grid[best] = v;
            search();
            grid[best] = 0;
            if (count >= limit) return;
        }
    };
    search();
    return { count, grid: first, grid2: second };
}

// ---- 作る ---------------------------------------------------------------------------------

// 重みつきで選ぶ（{ 名前: 重み }）。重み 0 は選ばない
function pickWeighted(weights, random) {
    const entries = Object.entries(weights).filter(([, w]) => w > 0);
    let r = random() * entries.reduce((s, [, w]) => s + w, 0);
    for (const [key, w] of entries) {
        r -= w;
        if (r < 0) return key;
    }
    return entries[entries.length - 1][0];
}

// ラテン方陣（各行・各列に 1〜N が1つずつ）を、でたらめな順の探索で作る
function randomLatinSquare(size, random) {
    const grid = new Array(size * size).fill(0);
    const rowUsed = new Array(size).fill(0);
    const colUsed = new Array(size).fill(0);
    const fill = (i) => {
        if (i === size * size) return true;
        const r = rowOf(size, i);
        const c = colOf(size, i);
        const order = shuffle(Array.from({ length: size }, (_, k) => k + 1), random);
        for (const v of order) {
            if ((rowUsed[r] | colUsed[c]) & bitOf(v)) continue;
            grid[i] = v;
            rowUsed[r] |= bitOf(v);
            colUsed[c] |= bitOf(v);
            if (fill(i + 1)) return true;
            rowUsed[r] &= ~bitOf(v);
            colUsed[c] &= ~bitOf(v);
            grid[i] = 0;
        }
        return false;
    };
    fill(0);
    return grid;
}

// 隣のマス（上下左右）
function neighbors(size, cell) {
    const r = rowOf(size, cell);
    const c = colOf(size, cell);
    const list = [];
    if (r > 0) list.push(cell - size);
    if (r < size - 1) list.push(cell + size);
    if (c > 0) list.push(cell - 1);
    if (c < size - 1) list.push(cell + 1);
    return list;
}

// マスの集まりを、つながった塊に分ける
function components(size, cells) {
    const left = new Set(cells);
    const parts = [];
    for (const start of cells) {
        if (!left.has(start)) continue;
        const part = [];
        const stack = [start];
        left.delete(start);
        while (stack.length) {
            const cell = stack.pop();
            part.push(cell);
            for (const next of neighbors(size, cell)) {
                if (left.has(next)) { left.delete(next); stack.push(next); }
            }
        }
        parts.push(part.sort((a, b) => a - b));
    }
    return parts;
}

// 答え（solution）に合う、この枠の演算と目標を決める
function makeCage(cells, solution, spec, random) {
    const values = cells.map(c => solution[c]);
    if (cells.length === 1) return { cells, op: '=', target: values[0] };
    if (cells.length === 2) {
        const options = {};
        for (const op of ['+', '−', '×', '÷']) {
            if ((spec.pair[op] ?? 0) > 0 && evaluate(op, values) !== null) options[op] = spec.pair[op];
        }
        if (!Object.keys(options).length) options['+'] = 1;
        const op = pickWeighted(options, random);
        return { cells, op, target: evaluate(op, values) };
    }
    const op = pickWeighted(spec.triple, random);
    return { cells, op, target: evaluate(op, values) };
}

// 盤を枠に分ける（つながったマスを、重みに従った大きさで切り取る）
function partition(size, spec, random) {
    const n = size * size;
    const taken = new Array(n).fill(false);
    const groups = [];
    for (const start of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
        if (taken[start]) continue;
        const want = Number(pickWeighted(spec.sizes, random));
        const group = [start];
        taken[start] = true;
        while (group.length < want) {
            const frontier = [];
            for (const cell of group) for (const next of neighbors(size, cell)) if (!taken[next] && !frontier.includes(next)) frontier.push(next);
            if (!frontier.length) break;
            const next = frontier[randomInt(random, frontier.length)];
            taken[next] = true;
            group.push(next);
        }
        groups.push(group.sort((a, b) => a - b));
    }
    // 取り残されて1マスになったものは、重みに従う割合だけ残し、あとは隣の小さな枠に併合する
    const total = Object.values(spec.sizes).reduce((s, w) => s + w, 0);
    const singleChance = (spec.sizes[1] ?? 0) / total;
    const maxCage = Math.max(...Object.keys(spec.sizes).map(Number));
    for (const group of groups.filter(g => g.length === 1)) {
        if (group.length !== 1 || random() < singleChance) continue;
        const owner = new Map();
        groups.forEach(g => g.forEach(c => owner.set(c, g)));
        const near = neighbors(size, group[0]).map(c => owner.get(c)).filter(g => g !== group && g.length < maxCage);
        if (!near.length) continue;
        const target = near.sort((a, b) => a.length - b.length)[0];
        target.push(group[0]);
        target.sort((a, b) => a - b);
        group.length = 0;
    }
    return groups.filter(g => g.length > 0);
}

const sortCages = (cages) => cages.sort((a, b) => a.cells[0] - b.cells[0]);

// 問題を作る。同じ (seed, difficulty) なら同じ問題。答えとシードは入れない
export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size } = spec;
    const random = createRandom((seed >>> 0) ^ (size * 0x9E3779B1));
    const noop = variantOfSeed(seed) === 'noop';
    const extra = noop ? { variant: 'noop' } : {};
    const cageOf = (cells) => {
        const cage = makeCage(cells, solution, spec, random);
        return noop && cage.op !== '=' ? { ...cage, op: HIDDEN_OP } : cage;
    };
    let solution = randomLatinSquare(size, random);
    let best = null;
    for (let attempt = 0; attempt < spec.attempts; attempt++) {
        if (attempt > 0 && attempt % 8 === 0) solution = randomLatinSquare(size, random);
        const cages = sortCages(partition(size, spec, random).map(cageOf));
        const puzzle = { size, ...extra, cages };
        const found = countSolutions(puzzle, 2);
        if (found.count === 1) return puzzle;
        // 解が2つ以上でも、いちばん解の少なそうな（枠の数が多い）ものを、補う元として覚えておく
        if (!best || cages.length > best.cages.length) best = puzzle;
    }
    // 補う：2つの解でちがうマスを、1マスの枠にして（残りはつながった塊ごとに枠を作り直して）、解が1つになるまで繰り返す
    let puzzle = best;
    for (let guard = 0; guard < size * size; guard++) {
        const found = countSolutions(puzzle, 2);
        if (found.count === 1) return puzzle;
        const answer = found.grid ?? solution;
        const diff = found.grid2 ? answer.findIndex((d, i) => d !== found.grid2[i]) : 0;
        const owner = cageIndex(puzzle);
        const cage = puzzle.cages[owner[diff]];
        const rest = cage.cells.filter(c => c !== diff);
        const cages = puzzle.cages.filter(c => c !== cage);
        cages.push({ cells: [diff], op: '=', target: solution[diff] });
        for (const part of components(size, rest)) cages.push(cageOf(part));
        puzzle = { size, ...extra, cages: sortCages(cages) };
    }
    return puzzle;
}

// 状態（盤の数字）から、数字の盤にする
export const filledGrid = (puzzle, values) => values.map(v => v || 0);

// ---- 理屈で決まる次の一手 ------------------------------------------------------------------

// 枠の中だけ（行・列の数字は見ない）で、そのマスに入れる数字が1つに決まるか
function cageOnlyDomain(puzzle, grid, cageK, cell) {
    const { cages } = prepare(puzzle);
    const { cells, tuples } = cages[cageK];
    const at = cells.indexOf(cell);
    let seen = 0;
    for (const tuple of tuples) {
        if (cells.every((c, i) => !grid[c] || grid[c] === tuple[i])) seen |= bitOf(tuple[at]);
    }
    return seen;
}

const cellName = (size, cell) => `上から${rowOf(size, cell) + 1}行目・左から${colOf(size, cell) + 1}列目`;

// 次の一手。決まるマスを理由つきで返す { cell, value, message }。決まるマスがなければ null
// 1. 候補が1つのマス（枠の計算と行・列の数字から）  2. 行・列の中で、その数字が入れるマスが1つだけ
export function nextDeduction(puzzle, grid) {
    const dom = domains(puzzle, grid);
    if (!dom) return null;
    const { size } = puzzle;
    const owner = cageIndex(puzzle);
    const n = size * size;
    for (let i = 0; i < n; i++) {
        if (grid[i] || popcount(dom[i]) !== 1) continue;
        const value = Math.log2(dom[i]);
        const cage = puzzle.cages[owner[i]];
        const byCage = cageOnlyDomain(puzzle, grid, owner[i], i);
        let why;
        if (cage.op === '=') why = `1マスの枠なので、目標の ${cage.target} がそのまま入ります`;
        else if (popcount(byCage) === 1) why = `枠「${cageLabel(cage)}」の計算で、${value} に決まります`;
        else why = `枠「${cageLabel(cage)}」の計算と、同じ行・列にある数字から、${value} だけが残ります`;
        return { cell: i, value, message: `${cellName(size, i)}は ${value} です（${why}）` };
    }
    for (let d = 1; d <= size; d++) {
        for (let k = 0; k < size; k++) {
            for (const kind of ['行', '列']) {
                const line = Array.from({ length: size }, (_, j) => (kind === '行' ? k * size + j : j * size + k));
                if (line.some(c => grid[c] === d)) continue;
                const spots = line.filter(c => !grid[c] && (dom[c] & bitOf(d)));
                if (spots.length === 1) {
                    const i = spots[0];
                    return { cell: i, value: d, message: `${cellName(size, i)}は ${d} です（${kind === '行' ? '同じ行' : '同じ列'}で、${d} が入れるのはここだけです）` };
                }
            }
        }
    }
    return null;
}

// 赤くなった理由を1つ、盤の下に出す短い文にする（理由がなければ空の文字列）。grid は、盤の数字
export function errorReason(puzzle, grid) {
    const { size } = puzzle;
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
    for (let k = 0; k < size; k++) {
        const row = twice(Array.from({ length: size }, (_, j) => k * size + j));
        if (row) return `同じ行に ${row} が2つあります`;
        const col = twice(Array.from({ length: size }, (_, j) => j * size + k));
        if (col) return `同じ列に ${col} が2つあります`;
    }
    const prepared = prepare(puzzle).cages; // 入る数字の組。目標と計算は puzzle の側にある
    for (const [k, cage] of puzzle.cages.entries()) {
        if (prepared[k].tuples.some(tuple => cage.cells.every((c, i) => !grid[c] || grid[c] === tuple[i]))) continue;
        const full = cage.cells.every(c => grid[c]);
        if (cage.op === '=') return `1マスの枠には ${cage.target} が入ります`;
        const name = `「${cageLabel(cage)}」の枠`;
        return full ? `${name}の計算が合いません` : `${name}は、この数字があると作れません`;
    }
    return '';
}

// 埋まりきっていない足し算の枠の、合計の続きの文。のこりのマスには、少なくとも 1 ずつ入る
export function restText(target, sum, rest) {
    if (sum > target) return `いま ${sum} で、${target} を超えています`;
    if (target - sum < rest) return `いま ${sum}、のこり ${rest} マスに入れると ${target} を超えます`;
    return `いま ${sum}、のこり ${rest} マスで ${target - sum} です`;
}
