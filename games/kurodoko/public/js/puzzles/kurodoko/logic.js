/**
 * クロドコ（Kurodoko）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, grid }   grid は size×size の数字。0 は数字なし、1 以上は「数字のマス」（かならず白）。答えは入れない
 * 状態 state  = { marks }        marks は 0（空き）・1（黒）・2（印＝白で確定）のマスごとの配列。数字のマスは 0 のまま（動かせない）
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 数字のマスは白。数字は、そのマスから縦横にまっすぐ見える白マスの数（自分を含む。黒か盤のはしで止まる）
 *   (2) 黒いマスは、縦横に隣りあわない
 *   (3) 白いマスは、全部が縦横につながっている
 * 印（2）は、白で確定させるための目印で、判定には使わない（黒でないマスは、印がなくても白）
 */

import { createRandom, shuffle } from '../../random.js';

// clueRatio：数字のマスの数の目安（白いマスのうち、この割合まで減らす。解が1つのまま減らせないときは、それより多くなる）
export const SPECS = {
    easy: { size: 5, clueRatio: 0.5, blackRatio: [0.2, 0.28] },
    normal: { size: 7, clueRatio: 0.4, blackRatio: [0.2, 0.28] },
    hard: { size: 9, clueRatio: 0.3, blackRatio: [0.2, 0.28] }
};

export const EMPTY = 0;
export const BLACK = 1;
export const MARK = 2;

// 伝播の中では、0＝まだ・1＝黒・2＝白
const UNK = 0;
const BLK = 1;
const WHT = 2;

// 方向（rays の並び）
export const DIRS = ['上', '下', '左', '右'];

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
        // rays[i][d]：マス i から、上・下・左・右に向かって、となりから順に並べたマス
        const rays = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            const up = [];
            const down = [];
            const left = [];
            const right = [];
            for (let k = r - 1; k >= 0; k--) up.push(k * size + c);
            for (let k = r + 1; k < size; k++) down.push(k * size + c);
            for (let k = c - 1; k >= 0; k--) left.push(r * size + k);
            for (let k = c + 1; k < size; k++) right.push(r * size + k);
            return [up, down, left, right];
        });
        geometryCache.set(size, { size, n, neighbors, rays });
    }
    return geometryCache.get(size);
}

// 問題ごとの索引：数字のマスの一覧
const indexCache = new WeakMap();
function indexOf(puzzle) {
    let ix = indexCache.get(puzzle);
    if (!ix) {
        const geo = geometry(puzzle.size);
        const clues = [];
        puzzle.grid.forEach((g, i) => { if (g > 0) clues.push(i); });
        ix = { puzzle, geo, size: puzzle.size, n: geo.n, grid: puzzle.grid, nb: geo.neighbors, rays: geo.rays, clues };
        indexCache.set(puzzle, ix);
    }
    return ix;
}

// 数字のマスを白にした、はじめの状態（0/1/2）
function baseStatus(ix) {
    const st = new Uint8Array(ix.n);
    for (const c of ix.clues) st[c] = WHT;
    return st;
}

// ───────── つながり（黒でないマスの連結成分と、切れ目になるマス） ─────────

// 黒でないマスの連結成分の番号（黒は -1）
function components(ix, st) {
    const comp = new Int16Array(ix.n).fill(-1);
    let count = 0;
    const stack = [];
    for (let s = 0; s < ix.n; s++) {
        if (st[s] === BLK || comp[s] >= 0) continue;
        comp[s] = count;
        stack.push(s);
        while (stack.length) {
            const v = stack.pop();
            for (const w of ix.nb[v]) if (st[w] !== BLK && comp[w] < 0) { comp[w] = count; stack.push(w); }
        }
        count++;
    }
    return { comp, count };
}

// 黒でないマスがひとつながりか（黒でないマスが無ければ true）
function isConnected(ix, st) {
    return components(ix, st).count <= 1;
}

// 切れ目（関節点）のうち、そこを黒くすると、白と決まったマスどうしが離れてしまうマス
function cutCells(ix, st) {
    const { n, nb } = ix;
    const disc = new Int16Array(n).fill(-1);
    const low = new Int16Array(n);
    const whites = new Int16Array(n);   // 部分木にある、白と決まったマスの数
    let totalWhite = 0;
    for (let i = 0; i < n; i++) if (st[i] === WHT) totalWhite++;
    const result = [];
    let time = 0;
    const visit = (v, parent) => {
        disc[v] = low[v] = time++;
        whites[v] = st[v] === WHT ? 1 : 0;
        let childrenWithWhite = 0;
        let essential = false;
        for (const w of nb[v]) {
            if (st[w] === BLK) continue;
            if (disc[w] < 0) {
                visit(w, v);
                whites[v] += whites[w];
                low[v] = Math.min(low[v], low[w]);
                if (low[w] >= disc[v]) {
                    if (whites[w] > 0) childrenWithWhite++;
                    // v を外すと w の側が切り離される。w の側にも、残りの側にも白があれば、v は外せない
                    if (parent >= 0 && whites[w] > 0 && totalWhite - whites[w] - (st[v] === WHT ? 1 : 0) > 0) essential = true;
                }
            } else if (w !== parent) low[v] = Math.min(low[v], disc[w]);
        }
        if (parent < 0 && childrenWithWhite >= 2) essential = true;
        if (essential && st[v] === UNK) result.push(v);
    };
    for (let s = 0; s < n; s++) {
        if (st[s] === BLK || disc[s] >= 0) continue;
        visit(s, -1);
    }
    return result;
}

// ───────── 数字の決まり（見える数） ─────────

// 数字のマス c から、方向 d に見える白の数は、min（白と決まったマスの連続）以上・max（黒でないマスの連続）以下
function rayBounds(ix, st, c) {
    const out = [];
    for (let d = 0; d < 4; d++) {
        const ray = ix.rays[c][d];
        let min = 0;
        while (min < ray.length && st[ray[min]] === WHT) min++;
        let max = min;
        while (max < ray.length && st[ray[max]] !== BLK) max++;
        out.push({ ray, min, max });
    }
    return out;
}

// 数字の決まりから決まるマスを emit(cell, value, item) で知らせる。矛盾すれば { kind: 'clue', cells } を返す（なければ null）
// item: { rule: 'clue-white' | 'clue-black', clue, dir, ... }
function clueRules(ix, st, emit) {
    for (const c of ix.clues) {
        const n = ix.grid[c];
        const target = n - 1;
        const bounds = rayBounds(ix, st, c);
        let sumMin = 0;
        let sumMax = 0;
        for (const b of bounds) { sumMin += b.min; sumMax += b.max; }
        if (sumMin > target || sumMax < target) return { kind: 'clue', cells: [c] };
        for (let d = 0; d < 4; d++) {
            const { ray, min, max } = bounds[d];
            const othersMin = sumMin - min;
            const othersMax = sumMax - max;
            // この方向に見える数は、L 以上 U 以下
            const lower = target - othersMax;
            const upper = target - othersMin;
            for (let k = 0; k < lower; k++) {
                if (st[ray[k]] !== WHT) emit(ray[k], WHT, { rule: 'clue-white', clue: c, dir: d, n, need: lower, othersMax });
            }
            if (upper < max && upper < ray.length) {
                // ray[0..upper] のどこかが黒でなければならない（そうでないと、U+1 マス以上見えてしまう）
                let candidate = -1;
                let candidates = 0;
                for (let k = 0; k <= upper; k++) {
                    if (st[ray[k]] !== WHT) { candidates++; candidate = ray[k]; }
                }
                if (candidates === 0) return { kind: 'clue', cells: [c] };
                if (candidates === 1) emit(candidate, BLK, { rule: 'clue-black', clue: c, dir: d, n, limit: upper });
            }
        }
    }
    return null;
}

// ───────── 伝播（解の数え上げと、ヒントの先読みで使う） ─────────

// st（0・1・2）を、決まりから決まるマスが無くなるまで進める。矛盾すれば { kind, cells } を返す（なければ null）
// kind: 'adjacent'（黒が隣りあう）・'clue'（数字が合わない）・'split'（白がつながらない）
function propagate(ix, st) {
    const { n, nb } = ix;
    for (;;) {
        let changed = false;
        for (let i = 0; i < n; i++) {
            if (st[i] !== BLK) continue;
            for (const j of nb[i]) {
                if (st[j] === BLK) return { kind: 'adjacent', cells: [i, j] };
                if (st[j] === UNK) { st[j] = WHT; changed = true; }
            }
        }
        if (changed) continue;
        // 数字
        let conflict = null;
        const failed = clueRules(ix, st, (cell, value) => {
            if (st[cell] === UNK) { st[cell] = value; changed = true; } else if (st[cell] !== value) conflict = { kind: 'clue', cells: [cell] };
        });
        if (failed) return failed;
        if (conflict) return conflict;
        if (changed) continue;
        // つながり：白と決まったマスは、同じ成分にいる。白のいない成分のマスは、黒にするしかない
        let whiteTotal = 0;
        for (let i = 0; i < n; i++) if (st[i] === WHT) whiteTotal++;
        if (!whiteTotal) return null;
        const { comp, count } = components(ix, st);
        if (count > 1) {
            let home = -1;
            for (let i = 0; i < n; i++) {
                if (st[i] !== WHT) continue;
                if (home < 0) home = comp[i];
                else if (comp[i] !== home) return { kind: 'split', cells: [i] };
            }
            for (let i = 0; i < n; i++) {
                if (st[i] === UNK && comp[i] !== home) { st[i] = BLK; changed = true; }
            }
            if (changed) continue;
        }
        for (const c of cutCells(ix, st)) { st[c] = WHT; changed = true; }
        if (!changed) return null;
    }
}

// 解の数え上げ：limit 個まで数える。解は「黒いマスの集合」。1つ目の解の黒マスの配列（0/1）も返す
export function countSolutions(puzzle, limit = 2) {
    const ix = indexOf(puzzle);
    let count = 0;
    let first = null;
    const search = (st0) => {
        const st = st0.slice();
        if (propagate(ix, st)) return;
        const target = st.indexOf(UNK);
        if (target < 0) {
            if (!first) first = Array.from(st, v => (v === BLK ? 1 : 0));
            count++;
            return;
        }
        // 分かれ道：決まっていないマスを、黒・白の順に試す
        for (const value of [BLK, WHT]) {
            if (count >= limit) return;
            const next = st.slice();
            next[target] = value;
            search(next);
        }
    };
    search(baseStatus(ix));
    return { count, black: first };
}

// ───────── 判定 ─────────

// マス c から、黒（1）のマスの配列で見える白の数（自分を含む。黒でないマスは、すべて白として数える）
function visibleCount(ix, black, c) {
    if (black[c]) return 0;
    let total = 1;
    for (let d = 0; d < 4; d++) {
        for (const cell of ix.rays[c][d]) {
            if (black[cell]) break;
            total++;
        }
    }
    return total;
}

// 黒（1）のマスの配列から、決まりをどれだけ破っているか
//   adjacent：隣りあう黒の組　wrongClues：見える数が数字と合わない数字のマス　islands：つながっていない白のマス
export function violations(puzzle, black) {
    const ix = indexOf(puzzle);
    const adjacent = [];
    for (let i = 0; i < ix.n; i++) {
        if (!black[i]) continue;
        for (const j of ix.nb[i]) if (j > i && black[j]) adjacent.push([i, j]);
    }
    const wrongClues = ix.clues.filter(c => visibleCount(ix, black, c) !== ix.grid[c]);
    const st = Uint8Array.from(black, b => (b ? BLK : UNK));
    const { comp, count } = components(ix, st);
    // いちばん大きい成分以外を、つながっていない白とする
    const sizes = new Array(count).fill(0);
    comp.forEach(c => { if (c >= 0) sizes[c]++; });
    const main = sizes.indexOf(Math.max(...sizes, 0));
    const islands = [];
    comp.forEach((c, i) => { if (c >= 0 && c !== main) islands.push(i); });
    return { adjacent, wrongClues, islands };
}

// いまの黒だけで見たときの、数字のマスごとの見える数（黒でないマスは白として数える）。{ cell: 数 }
export function visibleCounts(puzzle, black) {
    const ix = indexOf(puzzle);
    const out = {};
    for (const c of ix.clues) out[c] = visibleCount(ix, black, c);
    return out;
}

export const blackOf = (state) => state.marks.map(m => (m === BLACK ? 1 : 0));

// 印から st（0/1/2）を作る。数字のマスは白
export function statusOf(puzzle, marks) {
    const st = Uint8Array.from(marks, m => (m === BLACK ? BLK : m === MARK ? WHT : UNK));
    for (const c of indexOf(puzzle).clues) st[c] = WHT;
    return st;
}

// 状態の判定。solved は黒だけで決まる（印は見ない）。errors は、いまの時点でまちがいと言えるマス
//   黒が隣りあうマス・数字のマスのうち、どう足しても数字に届かない（黒のせいで見える数が足りない）か、白と決まったマスだけで数字を超えているもの
//   数字がすべて合い、黒が隣りあっていないのに、白がつながっていないとき：つながっていない白のマス
export function judge(puzzle, state) {
    const ix = indexOf(puzzle);
    const black = blackOf(state);
    const v = violations(puzzle, black);
    const bad = new Set();
    for (const [a, b] of v.adjacent) { bad.add(a); bad.add(b); }
    const st = statusOf(puzzle, state.marks);
    for (const c of ix.clues) {
        let sumMin = 0;
        let sumMax = 0;
        for (const b of rayBounds(ix, st, c)) { sumMin += b.min; sumMax += b.max; }
        if (sumMax < ix.grid[c] - 1 || sumMin > ix.grid[c] - 1) bad.add(c);
    }
    // 白が分かれるのは、黒を足しても直らないので、途中でもいつでも赤くする
    for (const i of v.islands) bad.add(i);
    return {
        solved: !v.adjacent.length && !v.wrongClues.length && !v.islands.length,
        errors: [...bad].sort((a, b) => a - b),
        violations: v
    };
}

// ───────── ヒント：理屈で決まるマス ─────────

// 方向の名前（rays の並びと同じ）
export const dirName = (d) => DIRS[d];

// いまの印から、1手で決まるマスを全部出す（連鎖はしない）。st は 0/1/2（印と黒と数字のマスを入れたもの。statusOf で作る）
// { cell, value（BLK か WHT）, rule, from, ... }
//   rule：'adjacent'（黒のとなりは白）・'clue-white'・'clue-black'（数字から）・'orphan'（白とつながれない）・'cut'（切れ目）
export function directDeductions(puzzle, st) {
    const ix = indexOf(puzzle);
    const out = [];
    const seen = new Set();
    const add = (item) => {
        if (st[item.cell] !== UNK) return;
        const key = `${item.cell}:${item.value}`;
        if (seen.has(key)) return;
        seen.add(key);
        out.push(item);
    };
    for (let i = 0; i < ix.n; i++) {
        if (st[i] === BLK) for (const j of ix.nb[i]) add({ cell: j, value: WHT, rule: 'adjacent', from: [i] });
    }
    clueRules(ix, st, (cell, value, item) => add({ cell, value, ...item, from: [item.clue] }));
    // 白とつながれないマス
    let whiteTotal = 0;
    for (let i = 0; i < ix.n; i++) if (st[i] === WHT) whiteTotal++;
    if (whiteTotal) {
        const { comp, count } = components(ix, st);
        if (count > 1) {
            const hasWhite = new Set();
            for (let i = 0; i < ix.n; i++) if (st[i] === WHT) hasWhite.add(comp[i]);
            for (let i = 0; i < ix.n; i++) if (st[i] === UNK && !hasWhite.has(comp[i])) add({ cell: i, value: BLK, rule: 'orphan', from: [] });
        }
    }
    for (const cell of cutCells(ix, st)) add({ cell, value: WHT, rule: 'cut', from: [] });
    return out;
}

// 先読み：cell を value にしたと仮定して伝播し、矛盾するか
function contradicts(ix, st, cell, value) {
    const trial = st.slice();
    trial[cell] = value;
    return propagate(ix, trial);
}

// 先読みで決まるマス（黒を優先）。{ cell, value, kind } か null
export function lookaheadDeduction(puzzle, st) {
    const ix = indexOf(puzzle);
    let white = null;
    for (let i = 0; i < ix.n; i++) {
        if (st[i] !== UNK) continue;
        const asWhite = contradicts(ix, st, i, WHT);
        if (asWhite) return { cell: i, value: BLK, kind: asWhite.kind };
        if (!white) {
            const asBlack = contradicts(ix, st, i, BLK);
            if (asBlack) white = { cell: i, value: WHT, kind: asBlack.kind };
        }
    }
    return white;
}

// 答えの黒マス（0/1 の配列）。ヒントで何度も使うので、問題ごとに覚える
const solutionCache = new WeakMap();
export function solutionBlack(puzzle) {
    if (!solutionCache.has(puzzle)) solutionCache.set(puzzle, countSolutions(puzzle, 1).black);
    return solutionCache.get(puzzle);
}

// ───────── 問題を作る ─────────

// 黒マスを選ぶ：隣りあわず、白が全部つながる。count 個になるまで足す（足せなくなったら、そこまで）
function pickBlacks(size, random, count) {
    const geo = geometry(size);
    const ix = { n: geo.n, nb: geo.neighbors };
    const st = new Uint8Array(geo.n);
    const order = shuffle(Array.from({ length: geo.n }, (_, i) => i), random);
    let placed = 0;
    for (const cell of order) {
        if (placed >= count) break;
        if (geo.neighbors[cell].some(j => st[j] === BLK)) continue;
        st[cell] = BLK;
        if (!isConnected(ix, st)) st[cell] = UNK;
        else placed++;
    }
    return st;
}

// 解が1つになるように、数字のマスを選ぶ：白いマスすべてに数字を置いて解が1つなら、解が1つのまま数字を減らしていく
export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    const geo = geometry(size);
    const ix = { n: geo.n, nb: geo.neighbors, rays: geo.rays };
    for (let round = 0; round < 400; round++) {
        const [lo, hi] = spec.blackRatio;
        const count = Math.round(geo.n * (lo + (hi - lo) * random()));
        const blacks = pickBlacks(size, random, count);
        const whites = [];
        for (let i = 0; i < geo.n; i++) if (blacks[i] !== BLK) whites.push(i);
        const black01 = Array.from(blacks, b => (b === BLK ? 1 : 0));
        const grid = new Array(geo.n).fill(0);
        for (const w of whites) grid[w] = visibleCount(ix, black01, w);
        if (countSolutions({ size, grid }, 2).count !== 1) continue;
        // 数字を、解が1つのまま減らす
        const goal = Math.ceil(whites.length * spec.clueRatio);
        let left = whites.length;
        for (const w of shuffle(whites.slice(), random)) {
            if (left <= goal) break;
            const keep = grid[w];
            grid[w] = 0;
            if (countSolutions({ size, grid }, 2).count === 1) left--;
            else grid[w] = keep;
        }
        return { size, grid };
    }
    throw new Error('問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const { errors, violations: v } = judge(puzzle, state);
    if (!errors.length) return null;
    if (v.adjacent.length) return '黒が隣りあっています';
    if (v.islands.length) return '白が分かれています';
    const ix = indexOf(puzzle);
    const st = statusOf(puzzle, state.marks);
    const bounds = ix.clues.map(c => {
        const rays = rayBounds(ix, st, c);
        return { need: ix.grid[c] - 1, min: rays.reduce((sum, b) => sum + b.min, 0), max: rays.reduce((sum, b) => sum + b.max, 0) };
    });
    if (bounds.some(b => b.min > b.need)) return '数字より多くのマスが見えています';
    if (bounds.some(b => b.max < b.need)) return '黒にさえぎられて、数字に届きません';
    return '白が分かれています';
}
