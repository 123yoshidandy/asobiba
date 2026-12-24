/**
 * スグル（Suguru）のロジック（DOM に触れない。サーバーとテストも読む）
 *
 * 問題  { size, blocks, givens }
 *         size    盤の1辺（正方形）
 *         blocks  マスごとのブロックの番号（0, 1, 2 …。長さ size*size。同じ番号のマスが1つのブロック）
 *         givens  マスごとの最初の数字（0 は空き）。答えは入れない
 * 状態  { values }   マスごとの数字（0 は空き）。最初の数字も入っている
 * 入力  { type: 'set', cell, value }   value は 0（消す）か 1〜そのブロックのマス数
 *
 * 決まり：n マスのブロックには 1〜n を1つずつ。縦・横・斜めに隣りあう8マスに、同じ数字を置かない
 * 解の探索は、ビットで持った候補の伝播（そのマスに入る数字が1つだけ・そのブロックでその数字が入るマスが1つだけ）と、場合分け
 * 生成：ブロックに分ける → 解を1つ作る → 最初の数字を、解が1つのまま、できるだけ減らす
 */

import { createRandom, shuffle } from '../../random.js';

// 難しさごとの盤の大きさと、最初の数字の割合の目安（keep：この割合まで減らす。0 は、解が1つのまま減らせるだけ減らす）
// logic：true なら、候補の伝播だけで解ける問題にする（false は、場合分けが要ってもよい）
export const SPECS = {
    easy: { size: 5, keep: 0.4, logic: true },
    normal: { size: 6, keep: 0.28, logic: true },
    hard: { size: 7, keep: 0, logic: true }
};
export const MAX_BLOCK = 5;

const popcount = (m) => { let c = 0; while (m) { m &= m - 1; c++; } return c; };
const bitValue = (m) => 31 - Math.clz32(m) + 1; // 立っているビットの数字（最上位）

// 盤の形から、ブロック・まわり8マスの表を作る
export function geometry(puzzle) {
    const { size, blocks } = puzzle;
    const n = size * size;
    const count = n ? Math.max(...blocks) + 1 : 0;
    const cells = Array.from({ length: count }, () => []);
    blocks.forEach((b, i) => cells[b].push(i));
    const around = Array.from({ length: n }, (_, i) => {
        const x = i % size;
        const y = Math.floor(i / size);
        const list = [];
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue;
                const nx = x + dx;
                const ny = y + dy;
                if (nx >= 0 && nx < size && ny >= 0 && ny < size) list.push(ny * size + nx);
            }
        }
        return list;
    });
    // 同じブロックの他のマス
    const mates = blocks.map((b, i) => cells[b].filter(j => j !== i));
    const cap = blocks.map(b => cells[b].length);
    return { size, n, blocks, count, cells, around, mates, cap };
}

// ---------- 候補の伝播と探索 ----------

// そのマスに入りうる数字を、ビットで持つ（1 → ビット0）。決まったマスは、ビットが1つ
function initialCandidates(geo, values) {
    return Array.from({ length: geo.n }, (_, i) => {
        const v = values[i];
        return v > 0 ? 1 << (v - 1) : (1 << geo.cap[i]) - 1;
    });
}

// 伝播：決まったマスの数字を、同じブロックとまわり8マスから消す。ブロックの中で入るマスが1つだけの数字は、そこに決める
// 行きづまり（入る数字がないマス・入る場所がない数字）なら false
function propagate(geo, cand) {
    let changed = true;
    while (changed) {
        changed = false;
        for (let i = 0; i < geo.n; i++) {
            const c = cand[i];
            if (c === 0) return false;
            if (c & (c - 1)) continue;
            for (const list of [geo.mates[i], geo.around[i]]) {
                for (const j of list) {
                    if (cand[j] & c) {
                        cand[j] &= ~c;
                        if (cand[j] === 0) return false;
                        changed = true;
                    }
                }
            }
        }
        for (let b = 0; b < geo.count; b++) {
            const cells = geo.cells[b];
            for (let v = 0; v < cells.length; v++) {
                const bit = 1 << v;
                let only = -1;
                let found = 0;
                for (const i of cells) {
                    if (cand[i] & bit) { found++; only = i; }
                }
                if (found === 0) return false;
                if (found === 1 && cand[only] !== bit) { cand[only] = bit; changed = true; }
            }
        }
    }
    return true;
}

// 解を limit 個まで数える。random があれば、場合分けの順をでたらめにして、最初の解を返す（解の作成用）
// budget（場合分けの回数の上限）を超えたら、打ち切って overflow を返す
function search(geo, values, { limit = 2, random = null, budget = Infinity } = {}) {
    let count = 0;
    let first = null;
    let nodes = 0;
    let overflow = false;
    const walk = (cand) => {
        if (overflow || count >= limit) return;
        if (++nodes > budget) { overflow = true; return; }
        if (!propagate(geo, cand)) return;
        let pick = -1;
        let best = 99;
        for (let i = 0; i < geo.n; i++) {
            const p = popcount(cand[i]);
            if (p > 1 && p < best) { best = p; pick = i; }
        }
        if (pick < 0) {
            count++;
            if (!first) first = cand.map(bitValue);
            return;
        }
        const options = [];
        for (let v = 1; v <= geo.cap[pick]; v++) if (cand[pick] & (1 << (v - 1))) options.push(v);
        if (random) shuffle(options, random);
        for (const v of options) {
            const next = cand.slice();
            next[pick] = 1 << (v - 1);
            walk(next);
            if (overflow || count >= limit) return;
        }
    };
    walk(initialCandidates(geo, values));
    return { count, solution: first, overflow };
}

// 候補の伝播だけで、最後まで解けるか
function solvableByLogic(geo, values) {
    const cand = initialCandidates(geo, values);
    if (!propagate(geo, cand)) return false;
    return cand.every(c => c && !(c & (c - 1)));
}

export function countSolutions(puzzle, limit = 2) {
    const result = search(geometry(puzzle), puzzle.givens, { limit });
    return { count: result.count, solution: result.solution };
}

export const solutionOf = (puzzle) => countSolutions(puzzle, 1).solution;

// ---------- 判定 ----------

// まちがい：同じブロックに同じ数字がある・まわり8マスに同じ数字がある、のマス（両方）。数字がブロックの大きさを超えるマスも
export function conflicts(puzzle, values) {
    const geo = geometry(puzzle);
    const bad = new Set();
    for (let i = 0; i < geo.n; i++) {
        const v = values[i];
        if (!v) continue;
        if (v > geo.cap[i]) { bad.add(i); continue; }
        for (const j of geo.mates[i]) if (values[j] === v) { bad.add(i); bad.add(j); }
        for (const j of geo.around[i]) if (values[j] === v) { bad.add(i); bad.add(j); }
    }
    return [...bad].sort((a, b) => a - b);
}

export function judge(puzzle, state) {
    const { values } = state;
    const errors = conflicts(puzzle, values);
    const filled = values.every(v => v > 0);
    const keepsGivens = puzzle.givens.every((g, i) => g === 0 || values[i] === g);
    return { solved: filled && !errors.length && keepsGivens, errors };
}

// ---------- ヒントの理屈 ----------

// いまの数字だけから、1手で決まるマス（候補が1つだけ／ブロックの中でその数字が入るマスが1つだけ）
export function singleDeductions(puzzle, values) {
    const geo = geometry(puzzle);
    const cand = initialCandidates(geo, new Array(geo.n).fill(0));
    // 置いてある数字のぶんだけ、候補を消す（伝播はしない）
    for (let i = 0; i < geo.n; i++) {
        const v = values[i];
        if (!v) continue;
        cand[i] = 1 << (v - 1);
        for (const j of [...geo.mates[i], ...geo.around[i]]) if (!values[j]) cand[j] &= ~(1 << (v - 1));
    }
    const found = [];
    for (let i = 0; i < geo.n; i++) {
        if (values[i] || popcount(cand[i]) !== 1) continue;
        const value = bitValue(cand[i]);
        // 理由に使う、まわりと同じブロックの数字のマス
        const from = [...geo.mates[i], ...geo.around[i]].filter(j => values[j] > 0);
        found.push({ rule: 'naked', cell: i, value, from: [...new Set(from)], cap: geo.cap[i] });
    }
    for (let b = 0; b < geo.count; b++) {
        const cells = geo.cells[b];
        for (let v = 1; v <= cells.length; v++) {
            if (cells.some(i => values[i] === v)) continue;
            const spots = cells.filter(i => !values[i] && (cand[i] & (1 << (v - 1))));
            if (spots.length === 1 && !found.some(f => f.cell === spots[0])) {
                const others = cells.filter(i => i !== spots[0]);
                // 理由に使うマス：同じブロックのほかのマスと、そこをふさいでいる、まわりの v（ブロックの外）
                const blockers = others.filter(i => !values[i]).flatMap(i => geo.around[i].filter(j => values[j] === v));
                found.push({ rule: 'hidden', cell: spots[0], value: v, from: [...new Set([...others, ...blockers])], cap: cells.length });
            }
        }
    }
    return found;
}

// ---------- 生成 ----------

// 盤をブロックに分ける：ランダムな種から、1〜MAX_BLOCK マスのかたまりを育てる。1マスのブロックは、となりに空きのあるブロックにくっつける
export function partition(size, random) {
    const n = size * size;
    const blocks = new Array(n).fill(-1);
    const sizes = [];
    const orth = (i) => {
        const x = i % size;
        const y = Math.floor(i / size);
        const list = [];
        if (x > 0) list.push(i - 1);
        if (x < size - 1) list.push(i + 1);
        if (y > 0) list.push(i - size);
        if (y < size - 1) list.push(i + size);
        return list;
    };
    const weights = [1, 2, 3, 5, 8]; // 1〜5 マスの出やすさ（2×2 の4マスは全部ちがう数字なので、大きなブロックが多くないと解がない）
    const order = shuffle(Array.from({ length: n }, (_, i) => i), random);
    for (const start of order) {
        if (blocks[start] >= 0) continue;
        let r = random() * weights.reduce((a, b) => a + b, 0);
        let target = 1;
        for (let k = 0; k < weights.length; k++) { r -= weights[k]; if (r < 0) { target = k + 1; break; } }
        const id = sizes.length;
        const region = [start];
        blocks[start] = id;
        while (region.length < target) {
            const frontier = [...new Set(region.flatMap(orth))].filter(j => blocks[j] < 0);
            if (!frontier.length) break;
            const j = frontier[Math.floor(random() * frontier.length)];
            blocks[j] = id;
            region.push(j);
        }
        sizes.push(region.length);
    }
    // 1マスのブロックを、となりの小さなブロックに入れる（半分ぐらいは1マスのまま残す）
    for (let i = 0; i < n; i++) {
        if (sizes[blocks[i]] !== 1 || random() < 0.4) continue;
        const near = orth(i).filter(j => sizes[blocks[j]] < MAX_BLOCK);
        if (!near.length) continue;
        const j = near[Math.floor(random() * near.length)];
        sizes[blocks[i]] = 0;
        blocks[i] = blocks[j];
        sizes[blocks[j]]++;
    }
    // 番号を 0 からの連番に振り直す
    const remap = new Map();
    return blocks.map(b => { if (!remap.has(b)) remap.set(b, remap.size); return remap.get(b); });
}

// 2×2 の4マスは全部ちがう数字なので、4マスのどれかは 4 マス以上のブロックでなければならない（解がある盤の必要条件）
function windowsFeasible(geo) {
    const { size, cap } = geo;
    for (let y = 0; y < size - 1; y++) {
        for (let x = 0; x < size - 1; x++) {
            const i = y * size + x;
            if (Math.max(cap[i], cap[i + 1], cap[i + size], cap[i + size + 1]) < 4) return false;
        }
    }
    return true;
}

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size } = spec;
    const n = size * size;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    for (let attempt = 0; attempt < 2000; attempt++) {
        const blocks = partition(size, random);
        const frame = { size, blocks, givens: new Array(n).fill(0) };
        const geo = geometry(frame);
        if (!windowsFeasible(geo)) continue;
        // 解を1つ作る
        const made = search(geo, frame.givens, { limit: 1, random, budget: 3000 });
        if (!made.solution) continue;
        const answer = made.solution;
        // 最初の数字：1マスのブロックの数字は決まっているので置かず、残りから、解が1つのまま減らす
        const givens = answer.map((v, i) => (geo.cap[i] === 1 ? 0 : v));
        const keepCount = Math.round(n * spec.keep);
        let left = givens.filter(g => g > 0).length;
        for (const cell of shuffle(Array.from({ length: n }, (_, i) => i), random)) {
            if (!givens[cell]) continue;
            if (left <= keepCount) break;
            const saved = givens[cell];
            givens[cell] = 0;
            const ok = spec.logic ? solvableByLogic(geo, givens) : search(geo, givens, { limit: 2 }).count === 1;
            if (ok) left--; else givens[cell] = saved;
        }
        if (left === 0) continue; // 数字がまったくない問題は作らない
        return { size, blocks, givens };
    }
    throw new Error('問題を作れませんでした');
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const geo = geometry(puzzle);
    const { values } = state;
    const repeats = (near) => values.some((v, i) => v && near[i].some(j => values[j] === v));
    if (repeats(geo.around)) return '同じ数字が、となり合っています（斜めも）';
    if (repeats(geo.mates)) return '同じブロックに、同じ数字があります';
    return conflicts(puzzle, values).length ? '数字がブロックの大きさを超えています' : null;
}
