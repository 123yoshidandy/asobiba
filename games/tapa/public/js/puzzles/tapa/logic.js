/**
 * タパ（Tapa）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, clues }   clues は size×size の配列。0 は数字なし、配列（1〜4個の数字。小さい順）は「数字のマス」（かならず白）。答えは入れない
 *                                 数字の 0 は「まわりに黒がない」。例：[1, 3] は、まわりの黒が「1つだけの連続」と「3つの連続」の2つに分かれる
 * 状態 state  = { marks }         marks は 0（空き）・1（黒）・2（印＝白で確定）のマスごとの配列。数字のマスは 0 のまま（動かせない）
 * 入力 input  = { type: 'mark', cell, value }   value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 数字のマスは白。数字のマスのまわり8マスをぐるりと見て、黒が続いているまとまり（連続した黒）の長さが、数字と合う
 *       数字が2つ以上なら、順不同で、それぞれが別のまとまり（まとまりの間には白が入る）。盤の外は白とみなす
 *   (2) 黒いマスは、全部が縦横につながって1つのかたまりになる
 *   (3) 黒が縦横2×2のかたまりを作ってはいけない
 * 印（2）は、白で確定させるための目印で、判定には使わない（黒でないマスは、印がなくても白）
 */

import { createRandom, shuffle } from '../../random.js';

// clueRatio：数字のマスの数の目安（白いマスのうち、この割合まで減らす。解が1つのまま減らせないときは、それより多くなる）
// density：解の黒の割合
export const SPECS = {
    easy: { size: 5, clueRatio: 0.7, density: [0.46, 0.54] },
    normal: { size: 7, clueRatio: 0.5, density: [0.46, 0.54] },
    hard: { size: 9, clueRatio: 0.3, density: [0.46, 0.54] }
};

export const EMPTY = 0;
export const BLACK = 1;
export const MARK = 2;

// 伝播の中では、0＝まだ・1＝黒・2＝白
const UNK = 0;
const BLK = 1;
const WHT = 2;

// 数字のマスのまわり8マスの並び（上から時計まわり）。[行の差, 列の差]
const RING = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]];
export const RING_NAMES = ['上', '右上', '右', '右下', '下', '左下', '左', '左上'];

// 8マスの黒の並び（ビット j が、RING の j 番目が黒）から、連続した黒の長さの列（小さい順。黒がなければ [0]）を返す
function runsOfMask(mask) {
    if (mask === 0) return [0];
    if (mask === 255) return [8];
    let start = 0;
    while (mask & (1 << start)) start++;
    const runs = [];
    let len = 0;
    for (let k = 1; k <= 8; k++) {
        if (mask & (1 << ((start + k) % 8))) len++;
        else if (len) { runs.push(len); len = 0; }
    }
    return runs.sort((a, b) => a - b);
}
// 数字の列から、並びの鍵を作る
const clueKey = (runs) => runs.join(',');

// 鍵 → その数字になる黒の並び（ビット）の一覧
const MASKS_BY_KEY = new Map();
for (let mask = 0; mask < 256; mask++) {
    const key = clueKey(runsOfMask(mask));
    if (!MASKS_BY_KEY.has(key)) MASKS_BY_KEY.set(key, []);
    MASKS_BY_KEY.get(key).push(mask);
}

// 盤の形（大きさごとに1度だけ作る）：ring[i][j] はマス i の j 番目のまわりのマス（盤の外は -1）
const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const ring = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            return RING.map(([dr, dc]) => {
                const rr = r + dr;
                const cc = c + dc;
                return rr < 0 || rr >= size || cc < 0 || cc >= size ? -1 : rr * size + cc;
            });
        });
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
        // 2×2 のかたまり（左上のマス番号から、4マス）
        const blocks = [];
        for (let r = 0; r < size - 1; r++) {
            for (let c = 0; c < size - 1; c++) {
                const a = r * size + c;
                blocks.push([a, a + 1, a + size, a + size + 1]);
            }
        }
        geometryCache.set(size, { size, n, ring, neighbors, blocks });
    }
    return geometryCache.get(size);
}

// 問題ごとの下ごしらえ（数字のマスごとに、あり得る黒の並び）
const indexCache = new WeakMap();
function indexOf(puzzle) {
    let ix = indexCache.get(puzzle);
    if (ix) return ix;
    const geo = geometry(puzzle.size);
    const isClue = new Uint8Array(geo.n);
    const clueCells = [];
    for (let i = 0; i < geo.n; i++) if (Array.isArray(puzzle.clues[i])) { isClue[i] = 1; clueCells.push(i); }
    const allowed = new Map();
    for (const c of clueCells) {
        // 盤の外と、ほかの数字のマス（かならず白）が黒になる並びは、はじめから除く
        let forced = 0;
        geo.ring[c].forEach((cell, j) => { if (cell < 0 || isClue[cell]) forced |= 1 << j; });
        allowed.set(c, (MASKS_BY_KEY.get(clueKey(puzzle.clues[c])) ?? []).filter(m => !(m & forced)));
    }
    ix = { size: puzzle.size, n: geo.n, ring: geo.ring, nb: geo.neighbors, blocks: geo.blocks, isClue, clueCells, allowed, clues: puzzle.clues };
    indexCache.set(puzzle, ix);
    return ix;
}

function baseStatus(ix) {
    const st = new Int8Array(ix.n);
    for (const c of ix.clueCells) st[c] = WHT;
    return st;
}

// 黒でないマス（白か未定）のつながりのうち、黒を含むもの。黒が全部1つにつながれるかを調べる
// 戻り値：{ reach（黒から行けるマス）, split（黒が複数の成分に分かれているか） }
function reachFromBlack(ix, st) {
    const comp = new Int16Array(ix.n).fill(-1);
    let count = 0;
    const blackComps = new Set();
    const stack = [];
    for (let s = 0; s < ix.n; s++) {
        if (st[s] !== BLK || comp[s] >= 0) continue;
        comp[s] = count;
        stack.push(s);
        while (stack.length) {
            const v = stack.pop();
            for (const w of ix.nb[v]) {
                if (comp[w] < 0 && st[w] !== WHT) { comp[w] = count; stack.push(w); }
            }
        }
        blackComps.add(count);
        count++;
    }
    return { comp, count };
}

// 理屈（1手で決まること）を1回ぶん調べる。決まったマスを emit(cell, value, rule, clue) で知らせる
// 矛盾が見つかったら false（失敗の種類は ix.fail に入る）
function rules(ix, st, emit, deep = false) {
    ix.branch = -1;
    let bestCount = 1e9;
    // (1) 数字：いまの黒と白に合う並びを絞り、どの並びでも同じになるマスを決める
    for (const c of ix.clueCells) {
        const ring = ix.ring[c];
        let count = 0;
        let and = 255;
        let or = 0;
        for (const mask of ix.allowed.get(c)) {
            let ok = true;
            for (let j = 0; j < 8; j++) {
                const cell = ring[j];
                if (cell < 0) continue;
                const v = st[cell];
                if (v === BLK ? !(mask & (1 << j)) : v === WHT ? (mask & (1 << j)) : false) { ok = false; break; }
            }
            if (ok) { count++; and &= mask; or |= mask; }
        }
        if (count === 0) { ix.fail = 'clue'; return false; }
        let unknown = -1;
        for (let j = 0; j < 8; j++) {
            const cell = ring[j];
            if (cell < 0 || st[cell] !== UNK) continue;
            if (and & (1 << j)) emit(cell, BLK, 'clue', c);
            else if (!(or & (1 << j))) emit(cell, WHT, 'clue', c);
            else if (unknown < 0) unknown = cell;
        }
        if (unknown >= 0 && count < bestCount) { bestCount = count; ix.branch = unknown; }
    }
    // (3) 2×2 のかたまり：3つ黒なら、残りは白
    for (const b of ix.blocks) {
        let black = 0;
        let free = -1;
        for (const cell of b) {
            if (st[cell] === BLK) black++;
            else if (st[cell] === UNK) free = cell;
        }
        if (black === 4) { ix.fail = 'block'; return false; }
        if (black === 3 && free >= 0) emit(free, WHT, 'block', -1);
    }
    // (2) つながり：黒が、白をよけて1つにつながれるか。黒につながれない未定のマスは白
    const { comp, count } = reachFromBlack(ix, st);
    if (count > 1) { ix.fail = 'split'; return false; }
    if (count === 1) {
        for (let i = 0; i < ix.n; i++) if (st[i] === UNK && comp[i] < 0) emit(i, WHT, 'island', -1);
        if (deep) {
            // 未定のマスを白にすると、黒が分かれてしまうなら、そのマスは黒
            for (let i = 0; i < ix.n; i++) {
                if (st[i] !== UNK || comp[i] < 0) continue;
                st[i] = WHT;
                const again = reachFromBlack(ix, st);
                st[i] = UNK;
                if (again.count > 1) emit(i, BLK, 'cut', -1);
            }
        }
    }
    return true;
}

// 決まるところまで、理屈を当てる（st を書き換える）。矛盾したら false
function propagate(ix, st) {
    for (let guard = 0; guard < 1000; guard++) {
        let changed = false;
        let bad = false;
        const ok = rules(ix, st, (cell, value) => {
            if (st[cell] === UNK) { st[cell] = value; changed = true; }
            else if (st[cell] !== value) bad = true;
        });
        if (!ok || bad) { if (bad) ix.fail = 'clue'; return false; }
        if (!changed) return true;
    }
    return true;
}

// 解の数え上げ（limit 個まで）。budget（探索の回数の上限）を超えたら打ち切って、limit 個あるものとして返す
export function countSolutions(puzzle, limit = 2, budget = Infinity) {
    const ix = indexOf(puzzle);
    const found = { count: 0, black: null, nodes: 0 };
    const search = (st) => {
        if (found.count >= limit) return;
        if (++found.nodes > budget) { found.count = limit; return; }
        if (!propagate(ix, st)) return;
        let cell = ix.branch;
        if (cell < 0) cell = st.indexOf(UNK);
        if (cell < 0) {
            if (st.indexOf(BLK) < 0) return;
            found.count++;
            if (!found.black) found.black = Array.from(st, v => (v === BLK ? 1 : 0));
            return;
        }
        for (const value of [BLK, WHT]) {
            const next = st.slice();
            next[cell] = value;
            search(next);
            if (found.count >= limit) return;
        }
    };
    search(baseStatus(ix));
    return { count: found.count, black: found.black };
}

const solutionCache = new WeakMap();
export function solutionBlack(puzzle) {
    if (!solutionCache.has(puzzle)) solutionCache.set(puzzle, countSolutions(puzzle, 1).black);
    return solutionCache.get(puzzle);
}

// 黒の配列（1 が黒）から、数字のマスごとの「まわりの黒の連続の長さ」（小さい順）
export function ringRuns(puzzle, black, cell) {
    const ring = geometry(puzzle.size).ring[cell];
    let mask = 0;
    ring.forEach((c, j) => { if (c >= 0 && black[c]) mask |= 1 << j; });
    return runsOfMask(mask);
}

// ルールの違反（黒の配列から）
export function violations(puzzle, black) {
    const ix = indexOf(puzzle);
    const wrongClues = ix.clueCells.filter(c => black[c] || clueKey(ringRuns(puzzle, black, c)) !== clueKey(puzzle.clues[c]));
    const blocks = ix.blocks.filter(b => b.every(cell => black[cell]));
    // 黒のつながり
    const seen = new Uint8Array(ix.n);
    const groups = [];
    for (let s = 0; s < ix.n; s++) {
        if (!black[s] || seen[s]) continue;
        const group = [s];
        seen[s] = 1;
        for (let k = 0; k < group.length; k++) {
            for (const w of ix.nb[group[k]]) if (black[w] && !seen[w]) { seen[w] = 1; group.push(w); }
        }
        groups.push(group);
    }
    return { wrongClues, blocks, groups };
}

export const blackOf = (state) => state.marks.map(m => (m === BLACK ? 1 : 0));

// いまの黒だけで見たとき、まわりの黒の並びが数字と合っている数字のマスの配列（真偽）
export function clueSatisfied(puzzle, black) {
    return puzzle.clues.map((clue, i) => Array.isArray(clue) && !black[i] && clueKey(ringRuns(puzzle, black, i)) === clueKey(clue));
}

// 印（marks）から、伝播の状態を作る（黒の印＝黒、白の印・数字のマス＝白、空き＝まだ）
export function statusOf(puzzle, marks) {
    const ix = indexOf(puzzle);
    const st = baseStatus(ix);
    marks.forEach((m, i) => { if (!ix.isClue[i]) st[i] = m === BLACK ? BLK : m === MARK ? WHT : UNK; });
    return st;
}

// 数字のまわりに、いまの黒と白に合う塗り方が残っているか
function cluePossible(ix, st, c) {
    return ix.allowed.get(c).some(mask => ix.ring[c].every((cell, j) => {
        if (cell < 0) return true;
        const v = st[cell];
        return v === BLK ? Boolean(mask & (1 << j)) : v !== WHT || !(mask & (1 << j));
    }));
}

// 判定：{ solved, errors }。ルールだけで判定する（空きは、白かもしれないものとして）
export function judge(puzzle, state) {
    const ix = indexOf(puzzle);
    const marks = state.marks;
    const errors = new Set();
    const st = statusOf(puzzle, marks);
    // いまの黒と白の印だけで、数字が成り立たなくなっている
    for (const c of ix.clueCells) if (!cluePossible(ix, st, c)) errors.add(c);
    // 2×2 の黒
    for (const b of ix.blocks) if (b.every(cell => marks[cell] === BLACK)) for (const cell of b) errors.add(cell);
    // 黒が、白の印をよけてもつながれない（いちばん大きい成分のほかを示す）
    const { comp, count } = reachFromBlack(ix, st);
    if (count > 1) {
        const sizes = new Array(count).fill(0);
        for (let i = 0; i < ix.n; i++) if (st[i] === BLK) sizes[comp[i]]++;
        const keep = sizes.indexOf(Math.max(...sizes));
        for (let i = 0; i < ix.n; i++) if (st[i] === BLK && comp[i] !== keep) errors.add(i);
    }
    const black = blackOf(state);
    const v = violations(puzzle, black);
    const anyBlack = black.some(Boolean);
    const solved = anyBlack && !v.wrongClues.length && !v.blocks.length && v.groups.length === 1;
    return { solved, errors: [...errors].sort((a, b) => a - b) };
}

// ---- ヒントの理屈 ----

// 1手の理屈で決まるマス：[{ cell, value（1 黒・2 白）, rule, clue }]
export function directDeductions(puzzle, st) {
    const ix = indexOf(puzzle);
    const list = [];
    const seen = new Set();
    const work = st.slice();
    rules(ix, work, (cell, value, rule, clue) => {
        if (seen.has(cell)) return;
        seen.add(cell);
        list.push({ cell, value, rule, clue });
    }, true);
    return list;
}

// cell を value にしたとき、理屈だけで矛盾するか（その種類：clue・block・split）
function contradicts(ix, st, cell, value) {
    const next = st.slice();
    next[cell] = value;
    return propagate(ix, next) ? null : ix.fail;
}

// 先読み：ここを白（黒）とすると行きづまる、で決まるマス。なければ null
export function lookaheadDeduction(puzzle, st) {
    const ix = indexOf(puzzle);
    for (let cell = 0; cell < ix.n; cell++) {
        if (st[cell] !== UNK) continue;
        const asBlack = contradicts(ix, st, cell, BLK);
        if (asBlack) return { cell, value: WHT, kind: asBlack };
        const asWhite = contradicts(ix, st, cell, WHT);
        if (asWhite) return { cell, value: BLK, kind: asWhite };
    }
    return null;
}

// 数字のマス c のまわりで、いま黒に決まっているマスの数・まだのマスの数
export function ringCounts(puzzle, st, c) {
    const ring = geometry(puzzle.size).ring[c];
    let black = 0;
    let unknown = 0;
    for (const cell of ring) {
        if (cell < 0) continue;
        if (st[cell] === BLK) black++;
        else if (st[cell] === UNK) unknown++;
    }
    return { black, unknown };
}

// ---- 問題の作り方 ----

// 黒が全部つながって、2×2 を作らない解を、ランダムに作る（黒を1マスずつ、つながるところに足していく）
function randomBlacks(size, random, count) {
    const geo = geometry(size);
    const black = new Uint8Array(geo.n);
    const start = Math.floor(random() * geo.n);
    black[start] = 1;
    let have = 1;
    const makesBlock = (cell) => geo.blocks.some(b => b.includes(cell) && b.every(x => x === cell || black[x]));
    for (let tries = 0; have < count && tries < geo.n * 40; tries++) {
        const from = [];
        for (let i = 0; i < geo.n; i++) if (black[i]) from.push(i);
        const base = from[Math.floor(random() * from.length)];
        const next = geo.neighbors[base][Math.floor(random() * geo.neighbors[base].length)];
        if (black[next] || makesBlock(next)) continue;
        black[next] = 1;
        have++;
    }
    return black;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const size = spec.size;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    const geo = geometry(size);
    for (let round = 0; round < 400; round++) {
        const [lo, hi] = spec.density;
        const count = Math.round(geo.n * (lo + (hi - lo) * random()));
        const black = randomBlacks(size, random, count);
        // 黒が少なすぎる・数字を置ける白がほとんどない解は使わない
        const blackCount = black.reduce((a, b) => a + b, 0);
        if (blackCount < Math.round(geo.n * lo * 0.9)) continue;
        const whites = [];
        for (let i = 0; i < geo.n; i++) if (!black[i]) whites.push(i);
        // 白いマスすべてに数字を置く（数字のマスは白）
        const clues = new Array(geo.n).fill(0);
        for (const w of whites) clues[w] = ringRuns({ size }, black, w);
        if (countSolutions({ size, clues }, 2, 4000).count !== 1) continue;
        // 数字を、解が1つのまま減らす
        const goal = Math.ceil(whites.length * spec.clueRatio);
        let left = whites.length;
        for (const w of shuffle(whites.slice(), random)) {
            if (left <= goal) break;
            const keep = clues[w];
            clues[w] = 0;
            if (countSolutions({ size, clues }, 2, 300).count === 1) left--;
            else clues[w] = keep;
        }
        return { size, clues };
    }
    throw new Error('問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    if (!judge(puzzle, state).errors.length) return null;
    const ix = indexOf(puzzle);
    if (ix.blocks.some(b => b.every(cell => state.marks[cell] === BLACK))) return '黒が2×2になっています';
    const st = statusOf(puzzle, state.marks);
    if (ix.clueCells.some(c => !cluePossible(ix, st, c))) return '数字と黒の並びが合いません';
    return '黒がつながらなくなっています';
}
