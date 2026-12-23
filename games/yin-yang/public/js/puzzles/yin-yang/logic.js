/**
 * インヤン（Yin-Yang）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 { size, grid }：grid は size×size（左上から右へ、下へ）。0 は何もなし、1 は最初から白、2 は最初から黒（ヒントのマス。動かせない）
 * 状態 { marks }：長さ size×size。0 空き、1 白、2 黒（ヒントのマスの値は無視され、ヒントが優先される）
 * 入力 { type: 'mark', cell, value }（value は 0・1・2）
 * 決まり：(1) 白は全部、縦横につながる (2) 黒も全部、縦横につながる (3) 2×2 が全部同じ色になってはいけない
 */

import { createRandom, shuffle } from '../../random.js';

export const UNK = 0;
export const WHITE = 1;
export const BLACK = 2;

// 難しさごとの大きさと、ヒントのマスを減らす下限（盤のマスの数に対する割合）。解が1つのままなら、下限まで減らす
export const SPECS = {
    easy: { size: 5, minHints: 0.40 },
    normal: { size: 7, minHints: 0.28 },
    hard: { size: 9, minHints: 0.0 }
};

export const colorName = (c) => (c === WHITE ? '白' : '黒');
export const otherColor = (c) => (c === WHITE ? BLACK : WHITE);

// ───────── 盤の形 ─────────

const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const nb = Array.from({ length: n }, (_, i) => {
            const x = i % size;
            const y = Math.floor(i / size);
            const list = [];
            if (y > 0) list.push(i - size);
            if (x > 0) list.push(i - 1);
            if (x < size - 1) list.push(i + 1);
            if (y < size - 1) list.push(i + size);
            return list;
        });
        // 2×2 の4マス（左上・右上・左下・右下）
        const squares = [];
        for (let y = 0; y < size - 1; y++) {
            for (let x = 0; x < size - 1; x++) {
                const i = y * size + x;
                squares.push([i, i + 1, i + size, i + size + 1]);
            }
        }
        // マスごとの、そのマスを含む 2×2
        const squaresOfCell = Array.from({ length: n }, () => []);
        squares.forEach((sq) => sq.forEach((c) => squaresOfCell[c].push(sq)));
        geometryCache.set(size, { size, n, nb, squares, squaresOfCell, scratch: { disc: new Int16Array(n), low: new Int16Array(n), sub: new Int16Array(n) } });
    }
    return geometryCache.get(size);
}

// 問題の形が正しいか
export const validPuzzle = (puzzle) => {
    const size = puzzle?.size;
    return Number.isInteger(size) && size >= 2 && size <= 12
        && Array.isArray(puzzle.grid) && puzzle.grid.length === size * size
        && puzzle.grid.every(g => g === 0 || g === 1 || g === 2);
};
export const validState = (puzzle, state) => Array.isArray(state?.marks) && state.marks.length === puzzle.grid.length
    && state.marks.every(m => m === 0 || m === 1 || m === 2);

// 実際の色（ヒントがあればヒント、なければ印）の配列
export const colorsOf = (puzzle, marks) => puzzle.grid.map((g, i) => g || marks[i] || UNK);

// ───────── 伝播（解の数え上げと、ヒントの理屈・先読みで使う） ─────────

// st（0・1・2）を見て、いま決まるマスの一覧と、矛盾を返す（st は書き換えない）
// forced: [{ cell, value, rule, from }]（rule: 'square' 2×2 が全部同じになる・'orphan' ほかの同じ色とつながれない・'cut' 違う色にすると同じ色が分かれる）
// contradiction: null か { kind: 'square' | 'split', cells }
export function analyze(geo, st) {
    const { n, nb, squares } = geo;
    const forced = [];
    for (const sq of squares) {
        let w = 0;
        let b = 0;
        for (const c of sq) { if (st[c] === WHITE) w++; else if (st[c] === BLACK) b++; }
        if (w === 4 || b === 4) return { forced, contradiction: { kind: 'square', cells: sq.slice() } };
        if (w === 3 && b === 0) {
            const cell = sq.find(c => st[c] === UNK);
            if (cell !== undefined) forced.push({ cell, value: BLACK, rule: 'square', from: sq.filter(c => c !== cell) });
        } else if (b === 3 && w === 0) {
            const cell = sq.find(c => st[c] === UNK);
            if (cell !== undefined) forced.push({ cell, value: WHITE, rule: 'square', from: sq.filter(c => c !== cell) });
        }
    }
    // 2×2 で決まるマスがあれば、つながりの調べは、それを置いてからにする（軽い決まりから先に進める）
    if (forced.length) return { forced, contradiction: null };
    const orphans = [];
    const cuts = [];
    for (const color of [WHITE, BLACK]) {
        let root = -1;
        let total = 0;
        for (let i = 0; i < n; i++) if (st[i] === color) { if (root < 0) root = i; total++; }
        if (total < 1) continue;
        // 「その色か空き」のマスをたどり、切れ目（その先に同じ色があるマス）を探す
        const { disc, low, sub } = geo.scratch;
        disc.fill(-1);
        let clock = 0;
        let reached = 0;
        const dfs = (u, parent) => {
            disc[u] = low[u] = clock++;
            sub[u] = st[u] === color ? 1 : 0;
            if (st[u] === color) reached++;
            for (const v of nb[u]) {
                if (st[v] !== color && st[v] !== UNK) continue;
                if (disc[v] < 0) {
                    dfs(v, u);
                    sub[u] += sub[v];
                    low[u] = Math.min(low[u], low[v]);
                    if (u !== root && st[u] === UNK && low[v] >= disc[u] && sub[v] > 0) cuts.push({ cell: u, value: color, rule: 'cut', from: [] });
                } else if (v !== parent) low[u] = Math.min(low[u], disc[v]);
            }
        };
        dfs(root, -1);
        if (reached < total) {
            const lost = st.findIndex((v, i) => v === color && disc[i] < 0);
            return { forced, contradiction: { kind: 'split', cells: [lost] } };
        }
        for (let i = 0; i < n; i++) if (st[i] === UNK && disc[i] < 0) orphans.push({ cell: i, value: otherColor(color), rule: 'orphan', from: [] });
    }
    forced.push(...orphans, ...cuts);
    return { forced, contradiction: null };
}

// st を、決まるマスが無くなるまで進める（st を書き換える）。矛盾すれば { kind, cells } を返す（なければ null）
function propagate(geo, st) {
    for (;;) {
        const { forced, contradiction } = analyze(geo, st);
        if (contradiction) return contradiction;
        let changed = false;
        for (const f of forced) {
            if (st[f.cell] === UNK) { st[f.cell] = f.value; changed = true; } else if (st[f.cell] !== f.value) return { kind: 'split', cells: [f.cell] };
        }
        if (!changed) return null;
    }
}

// 解の数え上げ：limit 個まで数える。1つ目の解（1・2 の配列）も返す
// maxNodes：探索する節の数の上限（問題づくりで、時間をかけすぎないため。超えたら aborted: true で、数は途中までのもの）
export function countSolutions(puzzle, limit = 2, maxNodes = Infinity) {
    const geo = geometry(puzzle.size);
    const { n, nb } = geo;
    let count = 0;
    let first = null;
    let nodes = 0;
    let aborted = false;
    const search = (st0) => {
        if (++nodes > maxNodes) { aborted = true; return; }
        const st = st0.slice();
        if (propagate(geo, st)) return;
        // 次に決めるマス：色の決まったマスのとなりが多い空きマス
        let target = -1;
        let best = -1;
        for (let i = 0; i < n; i++) {
            if (st[i] !== UNK) continue;
            let around = 0;
            for (const j of nb[i]) if (st[j] !== UNK) around++;
            if (around > best) { best = around; target = i; }
        }
        if (target < 0) {
            count++;
            if (!first) first = st;
            return;
        }
        for (const value of [WHITE, BLACK]) {
            const next = st.slice();
            next[target] = value;
            search(next);
            if (count >= limit || aborted) return;
        }
    };
    search(puzzle.grid.slice());
    return { count, solution: first, aborted };
}

// 答え（1・2 の配列）。ヒントで何度も使うので、問題ごとに覚えておく
const solutionCache = new Map();
export function solutionOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!solutionCache.has(key)) {
        if (solutionCache.size > 20) solutionCache.delete(solutionCache.keys().next().value);
        solutionCache.set(key, countSolutions(puzzle, 1).solution);
    }
    return solutionCache.get(key);
}

// ───────── 判定 ─────────

// 状態のまちがい（いまの時点で、決まりに反しているマス）と、解けたか
// まちがい：2×2 が全部同じ色・同じ色が「その色か空き」でつながれない（つながれない側の小さい塊）
export function judge(puzzle, state) {
    const geo = geometry(puzzle.size);
    const { n, nb, squares } = geo;
    const st = colorsOf(puzzle, state.marks);
    const errors = new Set();
    for (const sq of squares) {
        if (sq.every(c => st[c] === WHITE) || sq.every(c => st[c] === BLACK)) sq.forEach(c => errors.add(c));
    }
    for (const color of [WHITE, BLACK]) {
        // 「その色か空き」でつながる成分ごとに、その色のマスを集める
        const merged = [];
        const belongs = new Array(n).fill(-1);
        for (let i = 0; i < n; i++) {
            if (st[i] !== color || belongs[i] >= 0) continue;
            const members = [];
            const queue = [i];
            const seen = new Set([i]);
            while (queue.length) {
                const u = queue.pop();
                if (st[u] === color) { belongs[u] = merged.length; members.push(u); }
                for (const v of nb[u]) {
                    if (seen.has(v) || (st[v] !== color && st[v] !== UNK)) continue;
                    seen.add(v);
                    queue.push(v);
                }
            }
            merged.push(members);
        }
        if (merged.length > 1) {
            let main = 0;
            merged.forEach((m, k) => { if (m.length > merged[main].length) main = k; });
            merged.forEach((m, k) => { if (k !== main) m.forEach(c => errors.add(c)); });
        }
    }
    const solved = errors.size === 0 && st.every(v => v !== UNK);
    return { solved, errors: [...errors].sort((a, b) => a - b) };
}

// ───────── ヒント（理屈・先読み） ─────────

// いま理屈1手で決まるマス（square → orphan → cut の順）
export function directDeductions(puzzle, st) {
    const { forced, contradiction } = analyze(geometry(puzzle.size), st);
    if (contradiction) return [];
    const order = { square: 0, orphan: 1, cut: 2 };
    return forced.filter(f => st[f.cell] === UNK).sort((a, b) => order[a.rule] - order[b.rule] || a.cell - b.cell);
}

// 先読み：ここを白（黒）とすると、理屈で次々に決まって矛盾するマスを探す。見つかれば { cell, value（決まる色）, kind（矛盾の種類）}
export function lookaheadDeduction(puzzle, st) {
    const geo = geometry(puzzle.size);
    for (let cell = 0; cell < geo.n; cell++) {
        if (st[cell] !== UNK) continue;
        for (const assumed of [WHITE, BLACK]) {
            const trial = st.slice();
            trial[cell] = assumed;
            const bad = propagate(geo, trial);
            if (bad) return { cell, value: otherColor(assumed), kind: bad.kind };
        }
    }
    return null;
}

// ───────── 問題づくり ─────────

// 1・2 の全部が埋まった盤が、決まりを満たすか（つながり・2×2）
export function isValidFull(geo, st) {
    for (const sq of geo.squares) {
        if (sq.every(c => st[c] === WHITE) || sq.every(c => st[c] === BLACK)) return false;
    }
    for (const color of [WHITE, BLACK]) {
        const start = st.indexOf(color);
        if (start < 0) return false;
        const seen = new Set([start]);
        const stack = [start];
        while (stack.length) {
            const u = stack.pop();
            for (const v of geo.nb[u]) if (st[v] === color && !seen.has(v)) { seen.add(v); stack.push(v); }
        }
        if (seen.size !== st.filter(v => v === color).length) return false;
    }
    return true;
}

// ランダムな答えの盤：マスをランダムな順に、ランダムな色で決めていき（決まりで決まるマスは、そのつど伝播で埋める）、行きづまったら戻る
// くし形の盤（白は左の列と偶数行、黒は右の列と奇数行）から崩す方法は、くし形からほとんど動けないので使わない
function randomSolution(size, random) {
    const geo = geometry(size);
    const { n, nb } = geo;
    let budget = 100;
    const fill = (st0) => {
        if (--budget < 0) return null;
        const st = st0.slice();
        if (propagate(geo, st)) return null;
        // 色の決まったマスのとなりの空きマスから、ランダムに選ぶ（なければ、どの空きマスでも）
        const open = [];
        const near = [];
        for (let i = 0; i < n; i++) {
            if (st[i] !== UNK) continue;
            open.push(i);
            if (nb[i].some(j => st[j] !== UNK)) near.push(i);
        }
        if (!open.length) return st;
        const pool = near.length ? near : open;
        const cell = pool[Math.floor(random() * pool.length)];
        const first = random() < 0.5 ? WHITE : BLACK;
        for (const value of [first, otherColor(first)]) {
            const next = st.slice();
            next[cell] = value;
            const done = fill(next);
            if (done) return done;
        }
        return null;
    };
    for (;;) {
        budget = 100;
        const result = fill(new Array(n).fill(UNK));
        if (result) return result;
    }
}

// 問題づくりで、解が1つか確かめる探索の節の数の上限（超えたら、そのヒントは残す）
const SEARCH_LIMIT = 200;

export function generate(seed, difficulty = 'normal') {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const { size } = spec;
    const random = createRandom((seed >>> 0) * 2654435761 + size);
    const geo = geometry(size);
    const answer = randomSolution(size, random);
    const grid = answer.slice();
    // ヒントのマスを、解が1つのまま、1つずつ減らす
    const floor = Math.ceil(geo.n * spec.minHints);
    let hints = geo.n;
    for (const cell of shuffle(Array.from({ length: geo.n }, (_, i) => i), random)) {
        if (hints <= floor) break;
        const keep = grid[cell];
        grid[cell] = 0;
        const trial = countSolutions({ size, grid }, 2, SEARCH_LIMIT);
        if (trial.count === 1 && !trial.aborted) hints--;
        else grid[cell] = keep;
    }
    return { size, grid };
}

// 赤くした所が反している決まりを、1つだけ短く言う（いくつもあるときは、場所が見て分かるものを先に）。まちがいがなければ null
export function errorReason(puzzle, state) {
    const { errors } = judge(puzzle, state);
    if (!errors.length) return null;
    const st = colorsOf(puzzle, state.marks);
    const same = geometry(puzzle.size).squares.some(sq => sq.every(c => st[c] === WHITE) || sq.every(c => st[c] === BLACK));
    if (same) return '2×2 が同じ色になっています';
    return `${st[errors[0]] === WHITE ? '白' : '黒'}が分かれています`;
}
