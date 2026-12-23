/**
 * クリーク（Creek）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, clues }   盤は size×size のマス。clues は「マスの頂点（4つのマスが集まる交点）」ごとの数字の配列
 *                                 頂点は (size-1)×(size-1) 個（盤のふちの交点は使わない）。-1 は数字なし、0〜4 は数字
 *                                 頂点 v（行 r・列 c）は、マス (r,c)・(r,c+1)・(r+1,c)・(r+1,c+1) が集まる交点（番号は r*(size-1)+c）
 * 状態 state  = { marks }          marks は 0（空き）・1（黒）・2（印＝白で確定）のマスごとの配列
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 頂点の数字は、その頂点に集まる4つのマスのうち、黒いマスの数
 *   (2) 黒でないマス（白）は、全部が縦横につながって、1つの領域になる（黒はつながっていなくてよい）
 * 印（2）は、白で確定させるための目印で、判定には使わない（黒でないマスは、印がなくても白）
 *
 * 画面とヒントで「光らせる・まちがいを示す」番号は、0〜size²-1 がマス、size² + v が頂点 v
 */

import { createRandom, shuffle } from '../../random.js';

// clueRatio：数字の数の目安（頂点のうち、この割合まで減らす。解が1つのまま減らせないときは、それより多くなる）
export const SPECS = {
    easy: { size: 5, clueRatio: 0.45, blackRatio: [0.36, 0.5] },
    normal: { size: 7, clueRatio: 0.38, blackRatio: [0.36, 0.5] },
    hard: { size: 9, clueRatio: 0.32, blackRatio: [0.36, 0.5] }
};

export const EMPTY = 0;
export const BLACK = 1;
export const MARK = 2;

// 伝播の中では、0＝まだ・1＝黒・2＝白
const UNK = 0;
const BLK = 1;
const WHT = 2;

// 盤の形（大きさごとに1度だけ作る）
const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const m = size - 1;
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
        // vertexCells[v]：頂点 v に集まるマス（左上・右上・左下・右下の順）
        const vertexCells = Array.from({ length: m * m }, (_, v) => {
            const r = Math.floor(v / m);
            const c = v % m;
            const base = r * size + c;
            return [base, base + 1, base + size, base + size + 1];
        });
        geometryCache.set(size, { size, n, m, v: m * m, neighbors, vertexCells });
    }
    return geometryCache.get(size);
}

export const clueIndices = (puzzle) => {
    const list = [];
    puzzle.clues.forEach((c, v) => { if (c >= 0) list.push(v); });
    return list;
};

// ---------- 数える・判定 ----------

// 黒の配列（0/1）→ 頂点ごとの黒の数
export function blackCounts(puzzle, black) {
    const geo = geometry(puzzle.size);
    return geo.vertexCells.map(cells => cells.reduce((s, c) => s + (black[c] ? 1 : 0), 0));
}

export const blackOf = (state) => state.marks.map(m => (m === BLACK ? 1 : 0));

// 黒でないマスの連結成分（成分の番号の配列。黒は -1）と、成分の数
function components(geo, isBlack) {
    const comp = new Int16Array(geo.n).fill(-1);
    let count = 0;
    const stack = [];
    for (let s = 0; s < geo.n; s++) {
        if (isBlack(s) || comp[s] >= 0) continue;
        comp[s] = count;
        stack.push(s);
        while (stack.length) {
            const cur = stack.pop();
            for (const nb of geo.neighbors[cur]) {
                if (!isBlack(nb) && comp[nb] < 0) { comp[nb] = count; stack.push(nb); }
            }
        }
        count++;
    }
    return { comp, count };
}

// 黒の配列（0/1）が決まりを満たすときの違反：数字が合わない頂点・白が分かれている（白のマスが2つ以上の成分）
export function violations(puzzle, black) {
    const geo = geometry(puzzle.size);
    const counts = blackCounts(puzzle, black);
    const wrongClues = [];
    puzzle.clues.forEach((c, v) => { if (c >= 0 && counts[v] !== c) wrongClues.push(v); });
    const { count } = components(geo, i => black[i] === 1);
    const whites = black.filter(b => !b).length;
    return { wrongClues, islands: count > 1 ? [count] : [], empty: whites === 0 };
}

// 状態の判定。errors は上の「番号」（マス・頂点）の昇順
//   頂点：黒が数字より多い／白の印を除いても、数字に届かない
//   マス：白の印が、黒で2つ以上に分かれた（印どうしがつながれない）。数字がすべて合ったときは、分かれた白の小さい側のマス
export function judge(puzzle, state) {
    const geo = geometry(puzzle.size);
    const marks = state.marks;
    const errors = [];
    let allMet = true;
    puzzle.clues.forEach((c, v) => {
        if (c < 0) return;
        const cells = geo.vertexCells[v];
        const b = cells.filter(i => marks[i] === BLACK).length;
        const w = cells.filter(i => marks[i] === MARK).length;
        if (b !== c) allMet = false;
        if (b > c || cells.length - w < c) errors.push(geo.n + v);
    });
    const { comp, count } = components(geo, i => marks[i] === BLACK);
    let islands = false;
    if (count > 1) {
        const sizes = new Array(count).fill(0);
        const markSizes = new Array(count).fill(0);
        for (let i = 0; i < geo.n; i++) {
            if (comp[i] < 0) continue;
            sizes[comp[i]]++;
            if (marks[i] === MARK) markSizes[comp[i]]++;
        }
        const weight = allMet ? sizes : markSizes;
        const holders = weight.filter(x => x > 0).length;
        if (holders >= 2) {
            islands = true;
            let keep = 0;
            weight.forEach((x, k) => { if (x > weight[keep]) keep = k; });
            for (let i = 0; i < geo.n; i++) {
                if (comp[i] < 0 || comp[i] === keep) continue;
                if (allMet || marks[i] === MARK) errors.push(i);
            }
        }
    }
    errors.sort((a, b) => a - b);
    const whites = marks.filter(m => m !== BLACK).length;
    const solved = allMet && count === 1 && whites > 0 && !islands;
    return { solved, errors };
}

// ---------- 伝播（解の探索・ヒントの理屈の元） ----------

// cs：マスごとの 0（まだ）・1（黒）・2（白）。数字の合計（そのときの黒の数と、まだのマスの数）で決まるマスを、決まらなくなるまで決めていく
// 決まったマスの数を返す。矛盾したら -1
function propagate(geo, clues, cs) {
    let total = 0;
    for (;;) {
        let changed = false;
        for (let v = 0; v < geo.v; v++) {
            const clue = clues[v];
            if (clue < 0) continue;
            const cells = geo.vertexCells[v];
            let b = 0;
            let u = 0;
            for (const i of cells) { if (cs[i] === BLK) b++; else if (cs[i] === UNK) u++; }
            if (b > clue || b + u < clue) return -1;
            if (u === 0) continue;
            if (b === clue) {
                for (const i of cells) if (cs[i] === UNK) { cs[i] = WHT; total++; }
                changed = true;
            } else if (b + u === clue) {
                for (const i of cells) if (cs[i] === UNK) { cs[i] = BLK; total++; }
                changed = true;
            }
        }
        const conn = connectivity(geo, cs);
        if (conn < 0) return -1;
        if (conn > 0) { total += conn; changed = true; }
        if (!changed) return total;
    }
}

// 白のつながりから決まるマス：白どうしが黒でない道でつながれなければ矛盾（-1）。白とつながれないマスは黒、黒にすると白が分かれるマスは白
// 決まったマスの数を返す
function connectivity(geo, cs) {
    let firstWhite = -1;
    let whiteCount = 0;
    for (let i = 0; i < geo.n; i++) if (cs[i] === WHT) { if (firstWhite < 0) firstWhite = i; whiteCount++; }
    if (firstWhite < 0) return 0;
    const reached = reach(geo, cs, firstWhite, -1);
    let reachedWhite = 0;
    for (let i = 0; i < geo.n; i++) if (cs[i] === WHT && reached[i]) reachedWhite++;
    if (reachedWhite < whiteCount) return -1;
    let changed = 0;
    for (let i = 0; i < geo.n; i++) if (cs[i] === UNK && !reached[i]) { cs[i] = BLK; changed++; }
    if (whiteCount >= 2) {
        for (let i = 0; i < geo.n; i++) {
            if (cs[i] !== UNK) continue;
            const r = reach(geo, cs, firstWhite, i);
            let ok = true;
            for (let j = 0; j < geo.n && ok; j++) if (cs[j] === WHT && !r[j]) ok = false;
            if (!ok) { cs[i] = WHT; changed++; }
        }
    }
    return changed;
}

// start から、黒でないマス（skip は黒として通らない）をたどって届くマス
function reach(geo, cs, start, skip) {
    const seen = new Uint8Array(geo.n);
    const stack = [start];
    seen[start] = 1;
    while (stack.length) {
        const cur = stack.pop();
        for (const nb of geo.neighbors[cur]) {
            if (seen[nb] || cs[nb] === BLK || nb === skip) continue;
            seen[nb] = 1;
            stack.push(nb);
        }
    }
    return seen;
}

// 解の数え上げ（limit 個まで）。{ count, black（1つ目の解の 0/1 の配列。なければ null）}
export function countSolutions(puzzle, limit = 2) {
    const geo = geometry(puzzle.size);
    const clues = puzzle.clues;
    let count = 0;
    let first = null;
    const search = (cs) => {
        if (propagate(geo, clues, cs) < 0) return;
        // 次に決めるマス：まだのマスが少ない頂点から選ぶ（なければ、最初のまだのマス）
        let pick = -1;
        let bestUnknown = 99;
        for (let v = 0; v < geo.v; v++) {
            if (clues[v] < 0) continue;
            const cells = geo.vertexCells[v];
            const u = cells.filter(i => cs[i] === UNK).length;
            if (u > 0 && u < bestUnknown) { bestUnknown = u; pick = cells.find(i => cs[i] === UNK); }
        }
        if (pick < 0) pick = cs.indexOf(UNK);
        if (pick < 0) {
            if (cs.indexOf(WHT) < 0) return; // 全部黒は、白が1つもないので答えにしない
            count++;
            if (!first) first = Array.from(cs, c => (c === BLK ? 1 : 0));
            return;
        }
        for (const value of [BLK, WHT]) {
            const next = Uint8Array.from(cs);
            next[pick] = value;
            search(next);
            if (count >= limit) return;
        }
    };
    search(new Uint8Array(geo.n));
    return { count, black: first };
}

const solutionCache = new Map();
export function solutionBlack(puzzle) {
    const key = `${puzzle.size}:${puzzle.clues.join(',')}`;
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 50) solutionCache.clear();
        solutionCache.set(key, countSolutions(puzzle, 1).black);
    }
    return solutionCache.get(key);
}

// ---------- ヒントの理屈 ----------

// 状態 → 伝播の cs（0 まだ・1 黒・2 白）
export function statusOf(puzzle, marks) {
    return Uint8Array.from(marks, m => (m === BLACK ? BLK : m === MARK ? WHT : UNK));
}

// 1手の理屈で決まるマス（{ cell, value（1 黒・2 白）, rule, ... }）の一覧
//   clue-full   頂点の数字ぶんの黒がもうあるので、残りは白
//   clue-need   頂点の数字に届くには、残りのマスが全部黒
//   orphan      白とつながれないマスは黒
//   cut         黒にすると白が分かれるマスは白
export function directDeductions(puzzle, cs) {
    const geo = geometry(puzzle.size);
    const found = [];
    const seen = new Set();
    const add = (item) => { if (!seen.has(item.cell)) { seen.add(item.cell); found.push(item); } };
    puzzle.clues.forEach((clue, v) => {
        if (clue < 0) return;
        const cells = geo.vertexCells[v];
        const b = cells.filter(i => cs[i] === BLK).length;
        const unknown = cells.filter(i => cs[i] === UNK);
        if (!unknown.length) return;
        if (b === clue) for (const cell of unknown) add({ cell, value: WHT, rule: 'clue-full', vertex: v, n: clue, from: [geo.n + v] });
        else if (b + unknown.length === clue) for (const cell of unknown) add({ cell, value: BLK, rule: 'clue-need', vertex: v, n: clue, others: unknown.length, from: [geo.n + v] });
    });
    const firstWhite = cs.indexOf(WHT);
    if (firstWhite >= 0) {
        const reached = reach(geo, cs, firstWhite, -1);
        for (let i = 0; i < geo.n; i++) if (cs[i] === UNK && !reached[i]) add({ cell: i, value: BLK, rule: 'orphan', from: [] });
        const whites = [];
        for (let i = 0; i < geo.n; i++) if (cs[i] === WHT) whites.push(i);
        if (whites.length >= 2) {
            for (let i = 0; i < geo.n; i++) {
                if (cs[i] !== UNK || !reached[i]) continue;
                const r = reach(geo, cs, firstWhite, i);
                if (whites.some(w => !r[w])) add({ cell: i, value: WHT, rule: 'cut', from: [] });
            }
        }
    }
    return found;
}

// 先読み：マスを白（または黒）としてみて、伝播が矛盾すれば、その逆。{ cell, value, kind } か null
export function lookaheadDeduction(puzzle, cs) {
    const geo = geometry(puzzle.size);
    const clues = puzzle.clues;
    // 数字に近いマスから調べる
    const order = [];
    for (let i = 0; i < geo.n; i++) if (cs[i] === UNK) order.push(i);
    for (const cell of order) {
        for (const value of [WHT, BLK]) {
            const trial = Uint8Array.from(cs);
            trial[cell] = value;
            const result = propagate(geo, clues, trial);
            if (result < 0) {
                return { cell, value: value === WHT ? BLK : WHT, kind: contradictionKind(geo, clues, trial) };
            }
        }
    }
    return null;
}

// 矛盾の種類（理由の文に使う）：数字が合わなくなった／白がつながらなくなった
function contradictionKind(geo, clues, cs) {
    const trial = Uint8Array.from(cs);
    // 数字だけで矛盾するかを見る（つながりを使わない伝播）
    for (;;) {
        let changed = false;
        for (let v = 0; v < geo.v; v++) {
            if (clues[v] < 0) continue;
            const cells = geo.vertexCells[v];
            let b = 0;
            let u = 0;
            for (const i of cells) { if (trial[i] === BLK) b++; else if (trial[i] === UNK) u++; }
            if (b > clues[v] || b + u < clues[v]) return 'clue';
            if (u === 0) continue;
            if (b === clues[v]) { for (const i of cells) if (trial[i] === UNK) trial[i] = WHT; changed = true; }
            else if (b + u === clues[v]) { for (const i of cells) if (trial[i] === UNK) trial[i] = BLK; changed = true; }
        }
        if (!changed) return 'split';
    }
}

// ---------- 問題を作る ----------

// 白が全部つながるように、黒を count 個選ぶ（ランダムな順に黒にしてみて、白が分かれるなら戻す）
function pickBlacks(geo, random, count) {
    const black = new Uint8Array(geo.n);
    const cs = new Uint8Array(geo.n);
    let placed = 0;
    for (const cell of shuffle(Array.from({ length: geo.n }, (_, i) => i), random)) {
        if (placed >= count) break;
        black[cell] = 1;
        for (let i = 0; i < geo.n; i++) cs[i] = black[i] ? BLK : UNK;
        const first = cs.indexOf(UNK);
        const reached = reach(geo, cs, first, -1);
        let ok = true;
        for (let i = 0; i < geo.n && ok; i++) if (cs[i] === UNK && !reached[i]) ok = false;
        if (ok) placed++;
        else black[cell] = 0;
    }
    return black;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    const geo = geometry(size);
    for (let round = 0; round < 400; round++) {
        const [lo, hi] = spec.blackRatio;
        const count = Math.round(geo.n * (lo + (hi - lo) * random()));
        const black = pickBlacks(geo, random, count);
        const clues = blackCounts({ size }, black);
        if (countSolutions({ size, clues }, 2).count !== 1) continue;
        // 数字を、解が1つのまま減らす
        const goal = Math.ceil(geo.v * spec.clueRatio);
        let left = geo.v;
        for (const v of shuffle(Array.from({ length: geo.v }, (_, i) => i), random)) {
            if (left <= goal) break;
            const keep = clues[v];
            clues[v] = -1;
            if (countSolutions({ size, clues }, 2).count === 1) left--;
            else clues[v] = keep;
        }
        return { size, clues };
    }
    throw new Error('問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const geo = geometry(puzzle.size);
    const marks = state.marks;
    const counts = puzzle.clues.map((c, v) => {
        const cells = geo.vertexCells[v];
        return { c, black: cells.filter(i => marks[i] === BLACK).length, open: cells.filter(i => marks[i] !== MARK).length };
    }).filter(x => x.c >= 0);
    if (counts.some(x => x.black > x.c)) return '黒が数字より多いところがあります';
    if (counts.some(x => x.open < x.c)) return '数字に届かなくなったところがあります';
    if (!judge(puzzle, state).errors.length) return null;
    return counts.every(x => x.black === x.c) ? '白が分かれています' : '白の印が、黒で分かれています';
}
