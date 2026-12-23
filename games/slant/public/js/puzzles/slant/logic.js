/**
 * スラント（Slant。ごきげんななめ）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, clues }   size×size のマスと、(size+1)×(size+1) の点。clues は点ごとの数字の文字列（長さ (size+1)²。'0'〜'4'、数字のない点は '.'）
 * 状態 state  = { cells }         cells はマスごとの 0（空き）・1（／）・2（＼）の配列（行ごとに左から右へ）
 * 入力 input  = { type: 'set', cell, value }   value は 0・1・2
 *
 * 決まり
 *   (1) どのマスにも、斜線を1本引く（／ か ＼）
 *   (2) 点の数字は、その点に触れる斜線の数（点は行ごとに左上から。マス (r, c) の四隅は、左上 = r*(size+1)+c、右上 = 左上+1、左下 = 左上+(size+1)、右下 = 左下+1）
 *   (3) 斜線は、つながって輪（閉じた形）を作らない
 * ／ はマスの右上と左下を、＼ は左上と右下を結ぶ
 */

import { createRandom, shuffle, randomInt } from '../../random.js';

export const SPECS = {
    easy: { size: 5 },
    normal: { size: 7 },
    hard: { size: 9 }
};

export const EMPTY = 0;
export const SLASH = 1; // ／
export const BACKSLASH = 2; // ＼
export const other = (value) => 3 - value;

// ---------- 盤の形 ----------

const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const side = size + 1;
        const n = size * size;
        const cellVertices = [];
        const vertexCells = Array.from({ length: side * side }, () => []);
        for (let i = 0; i < n; i++) {
            const tl = Math.floor(i / size) * side + (i % size);
            const tr = tl + 1;
            const bl = tl + side;
            const br = bl + 1;
            // ends[value]：その向きの斜線がつなぐ2つの点
            cellVertices.push({ tl, tr, bl, br, ends: [null, [tr, bl], [tl, br]] });
            vertexCells[tl].push({ cell: i, value: BACKSLASH });
            vertexCells[br].push({ cell: i, value: BACKSLASH });
            vertexCells[tr].push({ cell: i, value: SLASH });
            vertexCells[bl].push({ cell: i, value: SLASH });
        }
        geometryCache.set(size, { size, side, n, vertices: side * side, cellVertices, vertexCells });
    }
    return geometryCache.get(size);
}

export const vertexRC = (size, v) => ({ r: Math.floor(v / (size + 1)), c: v % (size + 1) });
export const clueAt = (puzzle, v) => {
    const ch = puzzle.clues[v];
    return ch >= '0' && ch <= '4' ? Number(ch) : -1;
};

// ---------- 輪の判定（つなぎ合わせ） ----------

function makeUnion(count) {
    const parent = new Int16Array(count);
    for (let i = 0; i < count; i++) parent[i] = i;
    const find = (x) => {
        while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
        return x;
    };
    return { find, union: (a, b) => { parent[find(a)] = find(b); } };
}

// 斜線がつながって輪になっているマス（輪の一部になる斜線のマス）。cells に 0 が混ざっていてもよい
export function loopCells(size, cells) {
    const geo = geometry(size);
    const edges = [];
    for (let i = 0; i < geo.n; i++) if (cells[i] === SLASH || cells[i] === BACKSLASH) edges.push({ cell: i, ends: geo.cellVertices[i].ends[cells[i]] });
    // 橋でない辺（輪に含まれる辺）：その辺を除いても両端がつながる辺
    const result = [];
    for (const edge of edges) {
        const uf = makeUnion(geo.vertices);
        for (const e of edges) if (e !== edge) uf.union(e.ends[0], e.ends[1]);
        if (uf.find(edge.ends[0]) === uf.find(edge.ends[1])) result.push(edge.cell);
    }
    return result;
}

// 点ごとの数え方：{ touch（触れている斜線の数）, empty（空きのマスの数）}
export function vertexCounts(size, cells, v) {
    let touch = 0;
    let empty = 0;
    for (const { cell, value } of geometry(size).vertexCells[v]) {
        if (cells[cell] === EMPTY) empty++;
        else if (cells[cell] === value) touch++;
    }
    return { touch, empty };
}

// 数字の決まりを破っている（もう守れない）点
export function violatedVertices(puzzle, cells) {
    const list = [];
    for (let v = 0; v < puzzle.clues.length; v++) {
        const k = clueAt(puzzle, v);
        if (k < 0) continue;
        const { touch, empty } = vertexCounts(puzzle.size, cells, v);
        if (touch > k || touch + empty < k) list.push(v);
    }
    return list;
}

// 点の数字をすべて満たしているか（空きがなければ ちょうど）
export function judge(puzzle, state) {
    const { size } = puzzle;
    const cells = state.cells;
    const loops = loopCells(size, cells);
    const bad = violatedVertices(puzzle, cells);
    const errors = new Set(loops);
    const geo = geometry(size);
    for (const v of bad) for (const { cell } of geo.vertexCells[v]) if (cells[cell] !== EMPTY) errors.add(cell);
    const filled = cells.every(x => x === SLASH || x === BACKSLASH);
    return { solved: filled && !errors.size && bad.length === 0, errors: [...errors].sort((a, b) => a - b) };
}

// ---------- 伝播 ----------

// vals（0・1・2 の配列）に、決まるマスを書き込む。矛盾したら false
export function propagate(geo, puzzle, vals) {
    const clueVertices = [];
    for (let v = 0; v < puzzle.clues.length; v++) if (clueAt(puzzle, v) >= 0) clueVertices.push(v);
    let changed = true;
    while (changed) {
        changed = false;
        for (const v of clueVertices) {
            const k = clueAt(puzzle, v);
            const list = geo.vertexCells[v];
            let touch = 0;
            let empty = 0;
            for (const { cell, value } of list) {
                if (vals[cell] === 0) empty++;
                else if (vals[cell] === value) touch++;
            }
            if (touch > k || touch + empty < k) return false;
            if (empty > 0 && (touch === k || touch + empty === k)) {
                for (const { cell, value } of list) if (vals[cell] === 0) vals[cell] = touch === k ? other(value) : value;
                changed = true;
            }
        }
        // 輪：つなぐと輪になる向きは使えない
        const uf = makeUnion(geo.vertices);
        for (let i = 0; i < geo.n; i++) {
            if (vals[i] === 0) continue;
            const [a, b] = geo.cellVertices[i].ends[vals[i]];
            if (uf.find(a) === uf.find(b)) return false;
            uf.union(a, b);
        }
        for (let i = 0; i < geo.n; i++) {
            if (vals[i] !== 0) continue;
            const cv = geo.cellVertices[i];
            const canSlash = uf.find(cv.tr) !== uf.find(cv.bl);
            const canBack = uf.find(cv.tl) !== uf.find(cv.br);
            if (!canSlash && !canBack) return false;
            if (canSlash !== canBack) {
                vals[i] = canSlash ? SLASH : BACKSLASH;
                const [a, b] = cv.ends[vals[i]];
                uf.union(a, b);
                changed = true;
            }
        }
    }
    return true;
}

// 決まるマスの数が一番多そうな空きマス（点の数字に近いところを先に）
function pickCell(geo, puzzle, vals) {
    let best = -1;
    let bestScore = -1;
    for (let i = 0; i < geo.n; i++) {
        if (vals[i] !== 0) continue;
        const cv = geo.cellVertices[i];
        let score = 0;
        for (const v of [cv.tl, cv.tr, cv.bl, cv.br]) {
            const k = clueAt(puzzle, v);
            if (k >= 0) score += 2 + (vertexCounts(geo.size, vals, v).empty <= 2 ? 3 : 0);
        }
        if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
}

// 解を limit 個まで数える。budget（探索の節の数）を超えたら aborted
export function countSolutions(puzzle, limit = 2, budget = Infinity, start = null) {
    const geo = geometry(puzzle.size);
    let count = 0;
    let first = null;
    let nodes = 0;
    let aborted = false;
    const dfs = (vals) => {
        if (aborted || count >= limit) return;
        if (++nodes > budget) { aborted = true; return; }
        if (!propagate(geo, puzzle, vals)) return;
        const cell = pickCell(geo, puzzle, vals);
        if (cell < 0) {
            count++;
            if (!first) first = vals.slice();
            return;
        }
        for (const value of [SLASH, BACKSLASH]) {
            const next = vals.slice();
            next[cell] = value;
            dfs(next);
            if (aborted || count >= limit) return;
        }
    };
    dfs(start ? Int8Array.from(start) : new Int8Array(geo.n));
    return { count, cells: first ? Array.from(first) : null, aborted };
}

// 答え（解は1つの問題）。問題ごとに覚える
const solutionCache = new WeakMap();
export function solutionOf(puzzle) {
    if (!solutionCache.has(puzzle)) solutionCache.set(puzzle, countSolutions(puzzle, 1).cells);
    return solutionCache.get(puzzle);
}

// 伝播だけで解けるか
function solvedByPropagation(geo, puzzle) {
    const vals = new Int8Array(geo.n);
    return propagate(geo, puzzle, vals) && vals.every(x => x !== 0);
}

// 先読み（ここをこうすると矛盾する）を許して解けるか。矛盾する向きがあれば、もう片方に決める
function lookaheadStep(geo, puzzle, vals) {
    for (let i = 0; i < geo.n; i++) {
        if (vals[i] !== 0) continue;
        for (const value of [SLASH, BACKSLASH]) {
            const trial = Int8Array.from(vals);
            trial[i] = value;
            if (!propagate(geo, puzzle, trial)) return { cell: i, value: other(value) };
        }
    }
    return null;
}
function solvedByLookahead(geo, puzzle) {
    const vals = new Int8Array(geo.n);
    for (let guard = 0; guard < geo.n + 2; guard++) {
        if (!propagate(geo, puzzle, vals)) return false;
        if (vals.every(x => x !== 0)) return true;
        const step = lookaheadStep(geo, puzzle, vals);
        if (!step) return false;
        vals[step.cell] = step.value;
    }
    return false;
}

// ---------- ヒントの理屈（人が使う順に、1手ずつ） ----------

// いまの盤（cells。まちがいがない前提）から、1手で決まるマスを探す。なければ null
export function nextDeduction(puzzle, cells) {
    const geo = geometry(puzzle.size);
    // 点の数字
    for (let v = 0; v < puzzle.clues.length; v++) {
        const k = clueAt(puzzle, v);
        if (k < 0) continue;
        const { touch, empty } = vertexCounts(puzzle.size, cells, v);
        if (empty === 0) continue;
        if (touch === k || touch + empty === k) {
            const free = geo.vertexCells[v].filter(({ cell }) => cells[cell] === 0);
            const near = geo.vertexCells[v].filter(({ cell }) => cells[cell] !== 0).map(({ cell }) => cell);
            const pick = free[0];
            const full = touch === k;
            return { rule: full ? 'full' : 'rest', vertex: v, k, touch, empty, cell: pick.cell, value: full ? other(pick.value) : pick.value, near };
        }
    }
    // 輪
    const uf = makeUnion(geo.vertices);
    for (let i = 0; i < geo.n; i++) if (cells[i] !== 0) uf.union(...geo.cellVertices[i].ends[cells[i]]);
    for (let i = 0; i < geo.n; i++) {
        if (cells[i] !== 0) continue;
        const cv = geo.cellVertices[i];
        const canSlash = uf.find(cv.tr) !== uf.find(cv.bl);
        const canBack = uf.find(cv.tl) !== uf.find(cv.br);
        if (canSlash !== canBack) return { rule: 'loop', cell: i, value: canSlash ? SLASH : BACKSLASH, cells: [i] };
    }
    return null;
}

// 先読み：ここを（片方の向きに）すると、ほかのマスが次々に決まって矛盾する
export function lookaheadDeduction(puzzle, cells) {
    const geo = geometry(puzzle.size);
    const step = lookaheadStep(geo, puzzle, Int8Array.from(cells));
    return step ? { rule: 'look', cell: step.cell, value: step.value } : null;
}

// ---------- 問題を作る ----------

// 輪のない斜線の配置を、でたらめに作る（どちらの向きも輪になるマスができたら、やり直し）
function randomSolution(size, random) {
    const geo = geometry(size);
    const uf = makeUnion(geo.vertices);
    const cells = [];
    for (let i = 0; i < geo.n; i++) {
        const cv = geo.cellVertices[i];
        const first = random() < 0.5 ? SLASH : BACKSLASH;
        let chosen = 0;
        for (const value of [first, other(first)]) {
            const [a, b] = cv.ends[value];
            if (uf.find(a) !== uf.find(b)) { chosen = value; break; }
        }
        if (!chosen) return null;
        uf.union(...cv.ends[chosen]);
        cells.push(chosen);
    }
    return cells;
}

export function cluesOf(size, cells) {
    const geo = geometry(size);
    let out = '';
    for (let v = 0; v < geo.vertices; v++) out += String(vertexCounts(size, cells, v).touch);
    return out;
}

// 解の探索の節の数の上限（むずかしい。これを超えたら、その数字は消さない）
const SEARCH_BUDGET = 3000;

export function generate(seed, difficulty) {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size } = spec;
    const geo = geometry(size);
    const random = createRandom(seed * 7919 + size);
    for (let attempt = 0; attempt < 50; attempt++) {
        const solution = randomSolution(size, random);
        if (!solution) continue;
        const full = cluesOf(size, solution).split('');
        const order = shuffle(Array.from({ length: geo.vertices }, (_, i) => i), random);
        const puzzle = { size, clues: full.join('') };
        // 数字を1つずつ消してみて、解が1つのままなら消す（難しさごとに、「解けるとはどういうことか」の条件がちがう）
        const stillGood = difficulty === 'easy'
            ? () => solvedByPropagation(geo, puzzle)
            : difficulty === 'normal'
                ? () => solvedByLookahead(geo, puzzle)
                : () => { const r = countSolutions(puzzle, 2, SEARCH_BUDGET); return !r.aborted && r.count === 1; };
        for (const v of order) {
            const chars = puzzle.clues.split('');
            chars[v] = '.';
            const saved = puzzle.clues;
            puzzle.clues = chars.join('');
            if (!stillGood()) puzzle.clues = saved;
        }
        if (countSolutions(puzzle, 2).count === 1) return { size, clues: puzzle.clues };
    }
    // 起こらないはず：全部の数字を残した問題（解が1つにならないことがある）
    const solution = randomSolution(size, createRandom(seed)) ?? new Array(geo.n).fill(SLASH);
    return { size, clues: cluesOf(size, solution) };
}

export const lineLabel = (value) => (value === SLASH ? '／' : '＼');
export { randomInt };

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const bad = violatedVertices(puzzle, state.cells);
    if (bad.some(v => vertexCounts(puzzle.size, state.cells, v).touch > clueAt(puzzle, v))) return '点の数字より多く、斜線がつながっています';
    if (bad.length) return '点の数字に届かなくなりました';
    return loopCells(puzzle.size, state.cells).length ? '斜線が輪になっています' : null;
}
