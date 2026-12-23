/**
 * スターバトル（Star Battle）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, k, regions }   regions は size×size のマスごとの領域の番号（0〜size-1。どの領域も縦横につながっている）。答えは入れない
 * 状態 state  = { marks }              marks は 0（空き）・1（星）・2（点＝星がないと決めた印）のマスごとの配列
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) どの行にも、どの列にも、どの領域にも、星がちょうど k 個（k は 1 か 2）
 *   (2) 星どうしは、斜めを含めて隣りあわない
 * 点（2）は、星がないと決めたマスの目印で、判定には使わない
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 5, k: 1 },
    normal: { size: 8, k: 1 },
    hard: { size: 10, k: 2 }
};

export const EMPTY = 0;
export const STAR = 1;
export const DOT = 2;

// 伝播の中では、0＝まだ・1＝星・2＝星ではない
const UNK = 0;
const STR = 1;
const EXC = 2;

const popcount = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };

// 盤の形（大きさごとに1度だけ作る）
const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const around = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            const list = [];
            for (let dr = -1; dr <= 1; dr++) {
                for (let dc = -1; dc <= 1; dc++) {
                    const rr = r + dr;
                    const cc = c + dc;
                    if ((dr || dc) && rr >= 0 && rr < size && cc >= 0 && cc < size) list.push(rr * size + cc);
                }
            }
            return list;
        });
        const side = Array.from({ length: n }, (_, i) => around[i].filter(j => j % size === i % size || Math.floor(j / size) === Math.floor(i / size)));
        geometryCache.set(size, { size, n, around, side });
    }
    return geometryCache.get(size);
}

// 行・列・領域のグループ（{ type, index, cells }）。type は 'row' | 'col' | 'region'
const groupCache = new WeakMap();
export function groupsOf(puzzle) {
    let groups = groupCache.get(puzzle);
    if (!groups) {
        const { size, regions } = puzzle;
        const rows = Array.from({ length: size }, (_, r) => ({ type: 'row', index: r, cells: Array.from({ length: size }, (_, c) => r * size + c) }));
        const cols = Array.from({ length: size }, (_, c) => ({ type: 'col', index: c, cells: Array.from({ length: size }, (_, r) => r * size + c) }));
        const regs = Array.from({ length: size }, (_, g) => ({ type: 'region', index: g, cells: [] }));
        regions.forEach((g, i) => regs[g]?.cells.push(i));
        groups = { row: rows, col: cols, region: regs, all: [...rows, ...cols, ...regs] };
        groupCache.set(puzzle, groups);
    }
    return groups;
}

// ---------------------------------------------------------------------------------------------
// 解の数え上げ（行ごとに、星の列を決めていく探索）

function placementMasks(size, k) {
    const out = [];
    const rec = (start, left, mask) => {
        if (!left) { out.push(mask); return; }
        for (let c = start; c < size; c++) rec(c + 2, left - 1, mask | (1 << c));
    };
    rec(0, k, 0);
    return out;
}

// limit 個まで解を数える。solutions は、星のマスが 1 の配列（マスごと）
export function solveAll(puzzle, limit = 2) {
    const { size: n, k, regions } = puzzle;
    const pls = placementMasks(n, k);
    const rowRegionMask = Array.from({ length: n }, () => new Array(n).fill(0));
    const hasRow = Array.from({ length: n }, () => new Array(n).fill(false));
    for (let r = 0; r < n; r++) {
        for (let c = 0; c < n; c++) {
            const g = regions[r * n + c];
            rowRegionMask[r][g] |= 1 << c;
            hasRow[g][r] = true;
        }
    }
    const rowRegs = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, g) => g).filter(g => hasRow[g][r]));
    // rowsAfter[g][r]：r より下で、領域 g のマスがある行の数
    const rowsAfter = Array.from({ length: n }, (_, g) => {
        const list = new Array(n).fill(0);
        for (let r = n - 2; r >= 0; r--) list[r] = list[r + 1] + (hasRow[g][r + 1] ? 1 : 0);
        return list;
    });
    // 行 r に置き方 idx を置くときの、領域ごとの増える数
    const incs = Array.from({ length: n }, (_, r) => pls.map(p => {
        const list = [];
        for (let g = 0; g < n; g++) {
            const m = rowRegionMask[r][g];
            if (m && p & m) list.push([g, popcount(p & m)]);
        }
        return list;
    }));

    const colCount = new Array(n).fill(0);
    const regCount = new Array(n).fill(0);
    const cur = new Array(n).fill(0);
    const solutions = [];

    const dfs = (r, prev) => {
        if (r === n) {
            const sol = new Uint8Array(n * n);
            for (let row = 0; row < n; row++) for (let c = 0; c < n; c++) if (cur[row] & (1 << c)) sol[row * n + c] = 1;
            solutions.push(sol);
            return;
        }
        const forbid = prev | (prev << 1) | (prev >> 1);
        let full = 0;
        for (let c = 0; c < n; c++) if (colCount[c] >= k) full |= 1 << c;
        for (let idx = 0; idx < pls.length && solutions.length < limit; idx++) {
            const p = pls[idx];
            if ((p & forbid) || (p & full)) continue;
            const inc = incs[r][idx];
            let ok = true;
            for (let q = 0; q < inc.length; q++) if (regCount[inc[q][0]] + inc[q][1] > k) { ok = false; break; }
            if (!ok) continue;
            for (let q = 0; q < inc.length; q++) regCount[inc[q][0]] += inc[q][1];
            for (let c = 0; c < n; c++) if (p & (1 << c)) colCount[c]++;
            // 残りの行で足りるか
            for (const g of rowRegs[r]) if (k - regCount[g] > k * rowsAfter[g][r]) { ok = false; break; }
            const left = n - 1 - r;
            for (let c = 0; c < n && ok; c++) if (k - colCount[c] > left) ok = false;
            if (ok) { cur[r] = p; dfs(r + 1, p); }
            for (let c = 0; c < n; c++) if (p & (1 << c)) colCount[c]--;
            for (let q = 0; q < inc.length; q++) regCount[inc[q][0]] -= inc[q][1];
        }
    };
    dfs(0, 0);
    return { count: solutions.length, solutions };
}

export function countSolutions(puzzle, limit = 2) {
    const { count, solutions } = solveAll(puzzle, limit);
    return { count, stars: solutions[0] ?? null };
}

// 答え（星のマスが 1 の配列）。解が1つの問題なので、1つ目の解
const answerCache = new WeakMap();
export function solutionStars(puzzle) {
    if (!answerCache.has(puzzle)) answerCache.set(puzzle, solveAll(puzzle, 1).solutions[0] ?? null);
    return answerCache.get(puzzle);
}

// ---------------------------------------------------------------------------------------------
// 判定

// 状態の星を 1 の配列にする
export const starsOf = (state) => Uint8Array.from(state.marks, m => (m === STAR ? 1 : 0));

// まちがい：隣りあう星・多すぎる行・列・領域の星。solved：全部の行・列・領域がちょうど k 個で、隣りあいもない
export function judge(puzzle, state) {
    const { size, k } = puzzle;
    const stars = starsOf(state);
    const { around } = geometry(size);
    const errors = new Set();
    stars.forEach((s, i) => {
        if (s && around[i].some(j => stars[j])) errors.add(i);
    });
    let exact = true;
    for (const group of groupsOf(puzzle).all) {
        const placed = group.cells.filter(i => stars[i]);
        if (placed.length > k) placed.forEach(i => errors.add(i));
        if (placed.length !== k) exact = false;
    }
    return { solved: exact && errors.size === 0, errors: [...errors].sort((a, b) => a - b) };
}

// ---------------------------------------------------------------------------------------------
// 理屈で決まるマス（ヒント）

// 状態の印から、判定用の配置を作る。星のとなり・星が k 個そろった行・列・領域のほかのマスは、星ではない
export function statusOf(puzzle, marks) {
    const st = new Int8Array(marks.length);
    marks.forEach((m, i) => { st[i] = m === STAR ? STR : m === DOT ? EXC : UNK; });
    closure(puzzle, st);
    return st;
}

// 星の周りと、そろったグループを星でないとする。矛盾（星の隣に星・k 個を超える）なら false
function closure(puzzle, st) {
    const { size, k } = puzzle;
    const { around } = geometry(size);
    const groups = groupsOf(puzzle).all;
    let changed = true;
    while (changed) {
        changed = false;
        for (let i = 0; i < st.length; i++) {
            if (st[i] !== STR) continue;
            for (const j of around[i]) {
                if (st[j] === STR) return false;
                if (st[j] === UNK) { st[j] = EXC; changed = true; }
            }
        }
        for (const g of groups) {
            let stars = 0;
            for (const i of g.cells) if (st[i] === STR) stars++;
            if (stars > k) return false;
            if (stars === k) for (const i of g.cells) if (st[i] === UNK) { st[i] = EXC; changed = true; }
        }
    }
    return true;
}

const needOf = (group, st, k) => {
    let stars = 0;
    let open = 0;
    for (const i of group.cells) { if (st[i] === STR) stars++; else if (st[i] === UNK) open++; }
    return { need: k - stars, open };
};

// 「m 個のグループ S の星は、みな m 個のグループ T の中に入り、星の数も同じ」なら、T のほかのマスは星ではない
function confineRules(puzzle, st, maxM) {
    const { k } = puzzle;
    const groups = groupsOf(puzzle);
    const found = [];
    const pairs = [['region', 'row'], ['region', 'col'], ['row', 'region'], ['col', 'region'], ['row', 'col'], ['col', 'row']];
    const info = {};
    for (const type of ['row', 'col', 'region']) info[type] = groups[type].map(g => ({ g, ...needOf(g, st, k) }));
    const cellGroup = (type) => {
        const map = new Int16Array(st.length);
        for (const g of groups[type]) for (const i of g.cells) map[i] = g.index;
        return map;
    };
    const maps = { row: cellGroup('row'), col: cellGroup('col'), region: cellGroup('region') };
    for (const [xType, yType] of pairs) {
        const xs = info[xType].filter(x => x.need > 0);
        const choose = (start, picked, m) => {
            if (picked.length === m) {
                const cells = [];
                for (const x of picked) for (const i of x.g.cells) if (st[i] === UNK) cells.push(i);
                if (!cells.length) return;
                const yset = new Set(cells.map(i => maps[yType][i]));
                if (yset.size !== m) return;
                const sumX = picked.reduce((a, x) => a + x.need, 0);
                const ys = [...yset].map(idx => info[yType][idx]);
                const sumY = ys.reduce((a, y) => a + y.need, 0);
                if (sumX !== sumY) return;
                const inX = new Set(cells);
                const excluded = [];
                for (const y of ys) for (const i of y.g.cells) if (st[i] === UNK && !inX.has(i)) excluded.push(i);
                if (excluded.length) found.push({ rule: 'confine', from: { type: xType, indexes: picked.map(x => x.g.index) }, to: { type: yType, indexes: ys.map(y => y.g.index) }, cells: excluded, source: cells, value: EXC });
                return;
            }
            for (let a = start; a < xs.length; a++) choose(a + 1, [...picked, xs[a]], m);
        };
        for (let m = 1; m <= maxM; m++) choose(0, [], m);
    }
    return found;
}

// 1手で決まるマス：{ cell, value(1=星・2=星ではない), rule, ... }
export function directDeductions(puzzle, st, { maxM = 3 } = {}) {
    const { k } = puzzle;
    const out = [];
    const seen = new Set();
    for (const group of groupsOf(puzzle).all) {
        const { need, open } = needOf(group, st, k);
        if (need > 0 && open === need) {
            for (const i of group.cells) if (st[i] === UNK && !seen.has(i)) { seen.add(i); out.push({ cell: i, value: STR, rule: 'last', group, need }); }
        }
    }
    for (const item of confineRules(puzzle, st, maxM)) {
        for (const cell of item.cells) out.push({ cell, value: EXC, rule: 'confine', from: item.from, to: item.to, source: item.source });
    }
    return out;
}

// 先読みの中で使う伝播（安いルールだけ）。矛盾なら { kind }、止まれば null
function propagate(puzzle, st) {
    const { k } = puzzle;
    const groups = groupsOf(puzzle).all;
    for (let guard = 0; guard < 400; guard++) {
        if (!closure(puzzle, st)) return { kind: 'clash' };
        let changed = false;
        for (const group of groups) {
            const { need, open } = needOf(group, st, k);
            if (need > open) return { kind: 'short' };
            if (need > 0 && need === open) {
                for (const i of group.cells) if (st[i] === UNK) { st[i] = STR; changed = true; }
            }
        }
        if (!changed) {
            const rules = confineRules(puzzle, st, 1);
            if (!rules.length) return null;
            for (const item of rules) for (const cell of item.cells) if (st[cell] === UNK) { st[cell] = EXC; changed = true; }
            if (!changed) return null;
        }
    }
    return null;
}

// 先読み：ここを星（星ではない）とすると矛盾する、というマスを探す。{ cell, value, kind }
export function lookaheadDeduction(puzzle, st) {
    let best = null;
    for (let i = 0; i < st.length; i++) {
        if (st[i] !== UNK) continue;
        const asStar = Int8Array.from(st);
        asStar[i] = STR;
        const bad = propagate(puzzle, asStar);
        if (bad) {
            // 星ではない、と決まる（星と決まる手のほうが進みが大きいので、あとで見つかれば置き換える）
            if (!best) best = { cell: i, value: EXC, kind: bad.kind };
            continue;
        }
        const asExc = Int8Array.from(st);
        asExc[i] = EXC;
        const bad2 = propagate(puzzle, asExc);
        if (bad2) return { cell: i, value: STR, kind: bad2.kind };
    }
    return best;
}

export const groupName = (puzzle, type, indexes) => {
    if (type === 'row') return `上から${indexes.map(i => i + 1).join('・')}行目`;
    if (type === 'col') return `左から${indexes.map(i => i + 1).join('・')}列目`;
    return indexes.length > 1 ? '光っている領域' : '光っている領域';
};

// ---------------------------------------------------------------------------------------------
// 問題の作り方

// 星の置き方：どの行・列にも k 個、斜めを含めて隣りあわない（ランダム）
export function randomStars(size, k, random) {
    const pls = placementMasks(size, k);
    const colCount = new Array(size).fill(0);
    const rows = new Array(size).fill(0);
    const dfs = (r, prev) => {
        if (r === size) return colCount.every(c => c === k);
        const forbid = prev | (prev << 1) | (prev >> 1);
        const order = shuffle(pls.map((_, i) => i), random);
        for (const idx of order) {
            const p = pls[idx];
            if (p & forbid) continue;
            let ok = true;
            for (let c = 0; c < size; c++) if ((p & (1 << c)) && colCount[c] >= k) ok = false;
            if (!ok) continue;
            for (let c = 0; c < size; c++) if (p & (1 << c)) colCount[c]++;
            let feasible = true;
            for (let c = 0; c < size; c++) if (k - colCount[c] > size - 1 - r) feasible = false;
            rows[r] = p;
            if (feasible && dfs(r + 1, p)) return true;
            for (let c = 0; c < size; c++) if (p & (1 << c)) colCount[c]--;
        }
        return false;
    };
    if (!dfs(0, 0)) return null;
    const stars = new Uint8Array(size * size);
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (rows[r] & (1 << c)) stars[r * size + c] = 1;
    return stars;
}

const side4 = (size, i) => {
    const r = Math.floor(i / size);
    const c = i % size;
    const out = [];
    if (r > 0) out.push(i - size);
    if (c > 0) out.push(i - 1);
    if (c < size - 1) out.push(i + 1);
    if (r < size - 1) out.push(i + size);
    return out;
};

// 星を領域に分ける（k=1：1つずつ。k=2：近い2つを組にして、星のあいだを道でつなぐ）。つなげなければ null
function seedRegions(size, k, stars, random) {
    const n = size * size;
    const regions = new Int16Array(n).fill(-1);
    const list = [];
    stars.forEach((s, i) => { if (s) list.push(i); });
    if (k === 1) {
        shuffle(list, random).forEach((cell, g) => { regions[cell] = g; });
        return regions;
    }
    // 組を作る：ランダムな星から、近い星（上位4つ）の1つと組む
    const rest = shuffle(list.slice(), random);
    const pairs = [];
    while (rest.length) {
        const a = rest.shift();
        const dist = (b) => Math.abs(Math.floor(a / size) - Math.floor(b / size)) + Math.abs((a % size) - (b % size));
        const near = rest.map((b, idx) => ({ idx, d: dist(b) + random() * 1.5 })).sort((x, y) => x.d - y.d).slice(0, 4);
        const pick = near[randomInt(random, near.length)];
        const [b] = rest.splice(pick.idx, 1);
        pairs.push([a, b]);
    }
    shuffle(pairs, random);
    pairs.forEach(([a, b], g) => { regions[a] = g; regions[b] = g; });
    // 組ごとに、星のあいだを道でつなぐ（ほかの領域のマスは通らない）
    for (let g = 0; g < pairs.length; g++) {
        const [a, b] = pairs[g];
        const prev = new Map([[a, -1]]);
        const queue = [a];
        let found = false;
        for (let head = 0; head < queue.length && !found; head++) {
            const cell = queue[head];
            for (const next of shuffle(side4(size, cell), random)) {
                if (prev.has(next) || (regions[next] !== -1 && regions[next] !== g)) continue;
                prev.set(next, cell);
                if (next === b) { found = true; break; }
                queue.push(next);
            }
        }
        if (!found) return null;
        for (let cell = b; cell !== -1; cell = prev.get(cell)) regions[cell] = g;
    }
    return regions;
}

// 残りのマスを、ランダムに領域を広げて埋める
function growRegions(size, regions, random) {
    const n = size * size;
    const frontier = Array.from({ length: size }, () => new Set());
    const addFrontier = (cell) => {
        for (const next of side4(size, cell)) if (regions[next] === -1) frontier[regions[cell]].add(next);
    };
    for (let i = 0; i < n; i++) if (regions[i] !== -1) addFrontier(i);
    let left = 0;
    for (let i = 0; i < n; i++) if (regions[i] === -1) left++;
    while (left > 0) {
        const open = [];
        for (let g = 0; g < size; g++) if (frontier[g].size) open.push(g);
        if (!open.length) return false;
        const g = open[randomInt(random, open.length)];
        const cells = [...frontier[g]];
        const cell = cells[randomInt(random, cells.length)];
        for (const set of frontier) set.delete(cell);
        regions[cell] = g;
        left--;
        addFrontier(cell);
    }
    return true;
}

// 領域 g からマス c を除いても、つながっているか
function connectedWithout(size, regions, g, c) {
    const cells = [];
    for (let i = 0; i < regions.length; i++) if (regions[i] === g && i !== c) cells.push(i);
    if (!cells.length) return false;
    const seen = new Set([cells[0]]);
    const stack = [cells[0]];
    while (stack.length) {
        const cell = stack.pop();
        for (const next of side4(size, cell)) if (next !== c && regions[next] === g && !seen.has(next)) { seen.add(next); stack.push(next); }
    }
    return seen.size === cells.length;
}

// 別の解がある間、その解を壊す向きに、領域の境のマスを動かす。直せなければ false
function repair(puzzle, target, other, random, minSize) {
    const { size, regions } = puzzle;
    const sizes = new Array(size).fill(0);
    regions.forEach(g => sizes[g]++);
    const options = [];
    for (let c = 0; c < regions.length; c++) {
        if (!other[c] || target[c]) continue;
        const a = regions[c];
        if (sizes[a] - 1 < minSize || !connectedWithout(size, regions, a, c)) continue;
        for (const next of side4(size, c)) if (regions[next] !== a) options.push([c, regions[next]]);
    }
    if (!options.length) {
        // 別の解が壊せない：星でないマスをランダムに動かして、形を変える
        for (let tries = 0; tries < 30; tries++) {
            const c = randomInt(random, regions.length);
            if (target[c]) continue;
            const a = regions[c];
            if (sizes[a] - 1 < minSize || !connectedWithout(size, regions, a, c)) continue;
            const nexts = side4(size, c).filter(next => regions[next] !== a);
            if (!nexts.length) continue;
            regions[c] = regions[nexts[randomInt(random, nexts.length)]];
            return true;
        }
        return false;
    }
    // 別の解で星になっているマスを、いくつかまとめて隣の領域に移す（1回で別の解をなるべく消す）
    const used = new Set();
    for (let t = 0; t < 12 && used.size < 3; t++) {
        const [c, b] = options[randomInt(random, options.length)];
        const a = regions[c];
        if (used.has(c) || sizes[a] - 1 < minSize || !connectedWithout(size, regions, a, c)) continue;
        sizes[a]--;
        sizes[b]++;
        regions[c] = b;
        used.add(c);
    }
    return used.size > 0;
}

const SALT = { easy: 11, normal: 23, hard: 37 };

// 大きさ size・星の数 k の、解が1つの問題を作る（同じシードなら同じ問題）
export function makePuzzle(seed, size, k, salt = 0) {
    const random = createRandom((seed * 7919 + salt * 104729 + size * 31 + k) >>> 0);
    const minSize = k === 1 ? 2 : 4;
    for (let attempt = 0; attempt < 400; attempt++) {
        const stars = randomStars(size, k, random);
        if (!stars) continue;
        const regions = seedRegions(size, k, stars, random);
        if (!regions || !growRegions(size, regions, random)) continue;
        const puzzle = { size, k, regions: Array.from(regions) };
        for (let step = 0; step < 40; step++) {
            const { count, solutions } = solveAll(puzzle, 2);
            if (count === 1) return puzzle;
            const other = solutions.find(s => s.some((v, i) => v !== stars[i]));
            if (!other || !repair(puzzle, stars, other, random, minSize)) break;
        }
    }
    throw new Error('スターバトルの問題を作れませんでした');
}

export function generate(seed, difficulty) {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    return makePuzzle(seed, spec.size, spec.k, SALT[difficulty] ?? 0);
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const stars = starsOf(state);
    const { around } = geometry(puzzle.size);
    if (stars.some((s, i) => s && around[i].some(j => stars[j]))) return '星が隣りあっています';
    const crowded = groupsOf(puzzle).all.find(group => group.cells.filter(i => stars[i]).length > puzzle.k);
    return crowded ? `${{ row: '行', col: '列', region: '領域' }[crowded.type]}の星が多すぎます` : null;
}
