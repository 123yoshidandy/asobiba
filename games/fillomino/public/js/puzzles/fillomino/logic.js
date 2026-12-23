/**
 * フィルオミノ（Fillomino）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, max, grid }  grid は size×size。ヒントの数字（1〜max）か、0（空き）。答えは入れない
 * 状態 state  = { cells }            cells は size×size の数字（0 は空き）。ヒントのマスは、最初から入っている
 * 入力 input  = { type: 'set', cell, value }   value は 0（消す）か 1〜max。ヒントのマスは変えられない
 *
 * 決まり：同じ数字で縦横につながったかたまりの大きさが、その数字と同じ（1 は1マス、4 は4マス）
 * 答えは1つ。数字は 1〜max だけを使う
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    // size 盤の大きさ / max 使う数字の最大 / weights 大きさ 1〜max のかたまりを作る割合 / keep ヒントをこの割合まで減らす（1 に近いほど多く残す。0 なら、減らせるだけ減らす）
    easy: { size: 5, max: 5, weights: [1, 3, 3, 2, 1], keep: 0.5 },
    normal: { size: 7, max: 6, weights: [1, 3, 3, 3, 2, 1], keep: 0.3 },
    hard: { size: 9, max: 9, weights: [1, 3, 3, 3, 3, 2, 2, 1, 1], keep: 0 }
};

const NODE_LIMIT_PUBLIC = 300000;
const NODE_LIMIT_GENERATE = 600;

// 盤の形（大きさごとに1度だけ作る）
const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const neighbors = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            const list = [];
            if (r > 0) list.push(i - size);
            if (c > 0) list.push(i - 1);
            if (c < size - 1) list.push(i + 1);
            if (r < size - 1) list.push(i + size);
            return list;
        });
        geometryCache.set(size, { size, n, neighbors });
    }
    return geometryCache.get(size);
}

// ---- かたまりの計算 ----

/**
 * 同じ数字でつながったかたまりを求める（空き 0 は数えない）
 * 返り値 { comp, sizes, values }：comp[i] はマス i のかたまり番号（空きは -1）、sizes[k]・values[k] はかたまり k の大きさと数字
 */
export function components(size, cells) {
    const { n, neighbors } = geometry(size);
    const comp = new Int16Array(n).fill(-1);
    const sizes = [];
    const values = [];
    const stack = [];
    for (let i = 0; i < n; i++) {
        if (cells[i] === 0 || comp[i] >= 0) continue;
        const id = sizes.length;
        let count = 0;
        comp[i] = id;
        stack.push(i);
        while (stack.length) {
            const c = stack.pop();
            count++;
            for (const nb of neighbors[c]) {
                if (comp[nb] < 0 && cells[nb] === cells[i]) { comp[nb] = id; stack.push(nb); }
            }
        }
        sizes.push(count);
        values.push(cells[i]);
    }
    return { comp, sizes, values };
}

// かたまり（マス from のもの）が、広がれる余地：自分と、空きのマス（avoid の数字で止められていないもの）を、つながるかぎり数えた数
function roomOf(size, cells, excl, from) {
    const { neighbors } = geometry(size);
    const v = cells[from];
    const bit = 1 << v;
    const seen = new Set([from]);
    const stack = [from];
    while (stack.length) {
        const c = stack.pop();
        for (const nb of neighbors[c]) {
            if (seen.has(nb)) continue;
            if (cells[nb] === v || (cells[nb] === 0 && !(excl[nb] & bit))) { seen.add(nb); stack.push(nb); }
        }
    }
    return seen.size;
}

// ---- 解の数え上げ（探索）----

/**
 * 解の数を、limit まで数える。nodeLimit を超えたら aborted: true
 * 返り値 { count, solution（1つ目の解。cells の形の配列。なければ null）, aborted }
 */
function search(puzzle, limit, nodeLimit) {
    const { size, max, grid } = puzzle;
    const { n, neighbors } = geometry(size);
    let count = 0;
    let solution = null;
    let nodes = 0;
    let aborted = false;

    // cells・excl は、枝ごとに写して持つ。excl[i] は、マス i にはなれない数字のビット
    const visit = (cells, excl) => {
        if (aborted || count >= limit) return;
        if (++nodes > nodeLimit) { aborted = true; return; }
        for (;;) {
            let changed = false;
            const { comp, sizes, values } = components(size, cells);
            // 大きすぎるかたまりは行きづまり
            for (let k = 0; k < sizes.length; k++) if (sizes[k] > values[k]) return;
            // かたまりごとの、広がれるマス
            const frontier = sizes.map(() => new Set());
            for (let i = 0; i < n; i++) {
                if (comp[i] < 0) continue;
                const k = comp[i];
                const v = values[k];
                for (const nb of neighbors[i]) {
                    if (cells[nb] !== 0) continue;
                    if (sizes[k] === v) { if (!(excl[nb] & (1 << v))) { excl[nb] |= 1 << v; changed = true; } } else if (!(excl[nb] & (1 << v))) frontier[k].add(nb);
                }
            }
            for (let k = 0; k < sizes.length; k++) {
                if (sizes[k] === values[k]) continue;
                // 広がれるマスがない・余地が足りない
                if (frontier[k].size === 0) return;
                const from = comp.indexOf(k);
                if (roomOf(size, cells, excl, from) < values[k]) return;
                if (frontier[k].size === 1) {
                    const [cell] = frontier[k];
                    cells[cell] = values[k];
                    changed = true;
                    break;
                }
            }
            if (changed) {
                // 排他のビットを足したあと、候補が1つ（または0）になったマスを決める
                for (let i = 0; i < n; i++) {
                    if (cells[i] !== 0) continue;
                    let only = 0;
                    let kinds = 0;
                    for (let v = 1; v <= max; v++) if (!(excl[i] & (1 << v))) { only = v; kinds++; }
                    if (kinds === 0) return;
                    if (kinds === 1) cells[i] = only;
                }
                continue;
            }
            break;
        }
        // ここまでで決まらないマスが残っているか
        let empty = -1;
        for (let i = 0; i < n; i++) if (cells[i] === 0) { empty = i; break; }
        if (empty < 0) {
            // すべて埋まった。広げ終わっていないかたまりがあれば行きづまり（上で見ているので、ここでは確認だけ）
            const { sizes, values } = components(size, cells);
            for (let k = 0; k < sizes.length; k++) if (sizes[k] !== values[k]) return;
            count++;
            if (!solution) solution = Array.from(cells);
            return;
        }
        // 枝分かれ：広げ終わっていないかたまりのうち、広がれるマスが最も少ないものを選び、「どのマスが次に同じ数字になるか」で分ける
        const { comp, sizes, values } = components(size, cells);
        let best = null;
        for (let k = 0; k < sizes.length; k++) {
            if (sizes[k] === values[k]) continue;
            const set = new Set();
            for (let i = 0; i < n; i++) {
                if (comp[i] !== k) continue;
                for (const nb of neighbors[i]) if (cells[nb] === 0 && !(excl[nb] & (1 << values[k]))) set.add(nb);
            }
            if (!best || set.size < best.cells.length) best = { k, v: values[k], cells: Array.from(set) };
        }
        if (best) {
            const e = Uint16Array.from(excl);
            for (const cell of best.cells) {
                const c2 = Uint8Array.from(cells);
                c2[cell] = best.v;
                visit(c2, Uint16Array.from(e));
                if (aborted || count >= limit) return;
                e[cell] |= 1 << best.v;
            }
            return;
        }
        // かたまりがすべて広げ終わっている：候補の最も少ない空きマスを選び、数字ごとに分ける
        let pick = -1;
        let pickKinds = 99;
        for (let i = 0; i < n; i++) {
            if (cells[i] !== 0) continue;
            let kinds = 0;
            for (let v = 1; v <= max; v++) if (!(excl[i] & (1 << v))) kinds++;
            if (kinds < pickKinds) { pick = i; pickKinds = kinds; }
        }
        for (let v = 1; v <= max; v++) {
            if (excl[pick] & (1 << v)) continue;
            const c2 = Uint8Array.from(cells);
            c2[pick] = v;
            visit(c2, Uint16Array.from(excl));
            if (aborted || count >= limit) return;
        }
    };

    visit(Uint8Array.from(grid), new Uint16Array(n));
    return { count, solution, aborted };
}

export function countSolutions(puzzle, limit = 2) {
    const { count, solution } = search(puzzle, limit, NODE_LIMIT_PUBLIC);
    return { count, cells: solution };
}

// 答えの cells（解は1つの問題だけ。なければ null）。同じ問題は1度だけ解く
const solutionCache = new WeakMap();
export function solutionCells(puzzle) {
    if (!solutionCache.has(puzzle)) solutionCache.set(puzzle, countSolutions(puzzle, 1).cells);
    return solutionCache.get(puzzle);
}

// ---- 判定 ----

/**
 * 今の状態の、ルールだけでの判定
 * errors：まちがいがはっきりしているマス（かたまりが数字より大きい・もう広がれない）
 * solved：全部埋まっていて、まちがいがない
 */
export function judge(puzzle, state) {
    const { size } = puzzle;
    const { cells } = state;
    const { comp, sizes, values } = components(size, cells);
    const noExcl = new Uint16Array(cells.length);
    const bad = new Set();
    const checked = new Set();
    for (let i = 0; i < cells.length; i++) {
        const k = comp[i];
        if (k < 0) continue;
        if (sizes[k] > values[k]) bad.add(k);
        else if (sizes[k] < values[k] && !checked.has(k)) {
            checked.add(k);
            if (roomOf(size, cells, noExcl, i) < values[k]) bad.add(k);
        }
    }
    const errors = [];
    for (let i = 0; i < cells.length; i++) if (comp[i] >= 0 && bad.has(comp[i])) errors.push(i);
    const full = cells.every(c => c !== 0);
    return { solved: full && errors.length === 0, errors };
}

// 完成したかたまり（大きさが数字と同じ）のマス
export function completeCells(size, cells) {
    const { comp, sizes, values } = components(size, cells);
    const out = new Set();
    for (let i = 0; i < cells.length; i++) if (comp[i] >= 0 && sizes[comp[i]] === values[comp[i]]) out.add(i);
    return out;
}

// ---- ヒントの理屈 ----

/**
 * 1手で決まるマスを探す（cells に、まちがいがない状態を渡す）
 * 返り値 { cell, value, rule, from（理由になるマス）, need? } か null
 *   forced   広げ終わっていないかたまりが、広がれるマスを1つしか持たない
 *   only     数字の候補が、ほかの数字の完成したかたまりに止められて1つしか残らない
 */
export function simpleDeduction(puzzle, cells) {
    const { size, max } = puzzle;
    const { n, neighbors } = geometry(size);
    const { comp, sizes, values } = components(size, cells);
    const excl = new Uint16Array(n);
    for (let i = 0; i < n; i++) {
        if (comp[i] < 0 || sizes[comp[i]] !== values[comp[i]]) continue;
        for (const nb of neighbors[i]) if (cells[nb] === 0) excl[nb] |= 1 << values[comp[i]];
    }
    // 広がれるマスが1つだけのかたまり（足りないマスが少ないものから）
    let best = null;
    for (let k = 0; k < sizes.length; k++) {
        if (sizes[k] === values[k]) continue;
        const set = new Set();
        const members = [];
        for (let i = 0; i < n; i++) {
            if (comp[i] !== k) continue;
            members.push(i);
            for (const nb of neighbors[i]) if (cells[nb] === 0 && !(excl[nb] & (1 << values[k]))) set.add(nb);
        }
        if (set.size === 1 && (!best || values[k] - sizes[k] < best.need)) {
            best = { cell: [...set][0], value: values[k], rule: 'forced', from: members, need: values[k] - sizes[k] };
        }
    }
    if (best) return best;
    // 候補が1つのマス
    for (let i = 0; i < n; i++) {
        if (cells[i] !== 0) continue;
        let only = 0;
        let kinds = 0;
        for (let v = 1; v <= max; v++) if (!(excl[i] & (1 << v))) { only = v; kinds++; }
        if (kinds === 1) {
            const from = neighbors[i].filter(nb => comp[nb] >= 0 && sizes[comp[nb]] === values[comp[nb]]);
            return { cell: i, value: only, rule: 'only', from };
        }
    }
    return null;
}

// ---- 生成 ----

// 大きさ 1〜max のうち、重みに合わせて1つ選ぶ
function pickSize(weights, random) {
    const total = weights.reduce((a, b) => a + b, 0);
    let r = random() * total;
    for (let i = 0; i < weights.length; i++) {
        r -= weights[i];
        if (r < 0) return i + 1;
    }
    return weights.length;
}

// 盤を、大きさが max 以下のかたまりに分ける（まだ、隣りあうかたまりの大きさが同じになっているかもしれない）
function partition(size, spec, random) {
    const { n, neighbors } = geometry(size);
    const region = new Int16Array(n).fill(-1);
    const regions = [];
    for (const start of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
        if (region[start] >= 0) continue;
        const target = pickSize(spec.weights, random);
        const id = regions.length;
        const members = [start];
        region[start] = id;
        while (members.length < target) {
            const options = [];
            for (const c of members) for (const nb of neighbors[c]) if (region[nb] < 0 && !options.includes(nb)) options.push(nb);
            if (!options.length) break;
            const pick = options[randomInt(random, options.length)];
            region[pick] = id;
            members.push(pick);
        }
        regions.push(members);
    }
    return { region, regions };
}

// マスを取りのぞいても、かたまりがつながっているか
function staysConnected(size, members, removed) {
    const { neighbors } = geometry(size);
    const rest = members.filter(c => c !== removed);
    if (rest.length <= 1) return true;
    const seen = new Set([rest[0]]);
    const stack = [rest[0]];
    while (stack.length) {
        const c = stack.pop();
        for (const nb of neighbors[c]) if (!seen.has(nb) && nb !== removed && members.includes(nb)) { seen.add(nb); stack.push(nb); }
    }
    return seen.size === rest.length;
}

// 隣りあうかたまりの大きさが同じにならないように、つなげる・マスを渡す。直せなければ null
function repair(size, spec, region, regions, random) {
    const { n, neighbors } = geometry(size);
    const live = new Set(regions.map((_, i) => i));
    for (let step = 0; step < 120; step++) {
        const conflicts = [];
        for (let i = 0; i < n; i++) {
            for (const nb of neighbors[i]) {
                if (nb > i && region[i] !== region[nb] && regions[region[i]].length === regions[region[nb]].length) conflicts.push([i, nb]);
            }
        }
        if (!conflicts.length) return { region, regions };
        const [a, b] = conflicts[randomInt(random, conflicts.length)];
        const ra = region[a];
        const rb = region[b];
        const options = shuffle(['merge', 'ab', 'ba'], random);
        let done = false;
        for (const option of options) {
            if (option === 'merge') {
                if (regions[ra].length * 2 > spec.max) continue;
                for (const c of regions[rb]) region[c] = ra;
                regions[ra] = regions[ra].concat(regions[rb]);
                regions[rb] = [];
                live.delete(rb);
                done = true;
            } else {
                // 境のマスを、片方からもう片方へ渡す
                const [from, to, cell] = option === 'ab' ? [ra, rb, a] : [rb, ra, b];
                if (regions[from].length < 2 || regions[to].length + 1 > spec.max) continue;
                if (!staysConnected(size, regions[from], cell)) continue;
                regions[from] = regions[from].filter(c => c !== cell);
                regions[to] = regions[to].concat(cell);
                region[cell] = to;
                done = true;
            }
            if (done) break;
        }
    }
    return null;
}

function buildSolution(size, spec, random) {
    for (let attempt = 0; attempt < 200; attempt++) {
        const { region, regions } = partition(size, spec, random);
        const fixed = repair(size, spec, region, regions, random);
        if (!fixed) continue;
        const sol = new Array(size * size).fill(0);
        for (const members of fixed.regions) for (const c of members) sol[c] = members.length;
        // 問題の条件：かたまりの数字が1〜max に収まる（merge・渡しで max を超えない作りにしてある）
        if (sol.every(v => v >= 1 && v <= spec.max)) return sol;
    }
    return null;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size, max } = spec;
    const n = size * size;
    const random = createRandom((seed >>> 0) * 2654435761 + size * 7919);
    for (let round = 0; round < 40; round++) {
        const sol = buildSolution(size, spec, random);
        if (!sol) continue;
        // ヒントを全部のマスに置いた状態から、解が1つのまま、ランダムな順に減らしていく
        const grid = sol.slice();
        let hints = n;
        const floor = Math.ceil(n * spec.keep);
        for (const cell of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
            if (hints <= floor) break;
            const saved = grid[cell];
            grid[cell] = 0;
            const { count, aborted } = search({ size, max, grid }, 2, NODE_LIMIT_GENERATE);
            if (count === 1 && !aborted) hints--;
            else grid[cell] = saved;
        }
        return { size, max, grid };
    }
    throw new Error('問題を作れませんでした');
}

// ---- 文の部品（ヒントのメッセージで使う）----
export const cellName = (size, cell) => `上から${Math.floor(cell / size) + 1}行目・左から${(cell % size) + 1}列目`;

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const { comp, sizes, values } = components(puzzle.size, state.cells);
    if (comp.some(k => k >= 0 && sizes[k] > values[k])) return '数字より大きいかたまりがあります';
    return judge(puzzle, state).errors.length ? '数字の大きさまで広がれません' : null;
}
