/**
 * LITS（エルアイティーエス）のロジック。DOM に触れない（サーバーとテストも読む）
 *
 * 問題 puzzle = { size, regions }   regions は size×size の領域の番号（0 から順に。同じ番号は縦横につながっている）。答えは入れない
 * 状態 state  = { marks }           marks は 0（空き）・1（塗る）・2（印＝塗らないと決めた目印）のマスごとの配列
 * 入力 input  = { type: 'mark', cell, value } か { type: 'mark', cells, value }（なぞって、まとめて付けたもの）。value は 0・1・2
 *
 * 決まり（解の数え上げも、判定も、同じ）
 *   (1) 領域ごとに、ちょうど4マスつながった形（テトロミノ。L・I・T・S のどれか。回転・裏返しは同じ形）を1つ塗る
 *   (2) 塗ったマスは、全部が縦横につながっている
 *   (3) 同じ形のテトロミノは、辺で隣りあってはいけない（別の領域のもの）
 *   (4) 2×2 のマスが全部塗られてはいけない
 * 印（2）は、塗らないと決めるための目印で、判定には使わない（塗っていないマスは、印がなくても塗らない）
 *
 * 問題は、あらかじめ作って解が1つと確かめたもの（bank.js）を、シードで選び、回転・裏返しで変えたもの
 * 作り方（createPuzzle。scripts/make-bank.mjs が使う）は下のほう
 */

import { shuffle, randomInt } from '../../random.js';
import { BANK } from './bank.js';

export const SPECS = {
    easy: { size: 6, regions: 5 },
    normal: { size: 8, regions: 8 },
    hard: { size: 9, regions: 10 }
};

export const EMPTY = 0;
export const SHADE = 1;
export const MARK = 2;

export const SHAPES = ['L', 'I', 'T', 'S'];

// ---- 形（テトロミノ） ----

const BASES = {
    L: [[0, 0], [0, 1], [0, 2], [1, 2]],
    I: [[0, 0], [0, 1], [0, 2], [0, 3]],
    T: [[0, 0], [1, 0], [2, 0], [1, 1]],
    S: [[1, 0], [2, 0], [0, 1], [1, 1]]
};

const normalizeCells = (cells) => {
    const minX = Math.min(...cells.map(c => c[0]));
    const minY = Math.min(...cells.map(c => c[1]));
    return cells.map(([x, y]) => [x - minX, y - minY]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
};
const keyOf = (cells) => cells.map(c => c.join(',')).join(';');

// 向きごとの形（19通り）：{ code（SHAPES の番号）, cells（[dx, dy]）, w, h }
const ORIENTS = [];
const SHAPE_BY_KEY = new Map();
SHAPES.forEach((shape, code) => {
    const seen = new Set();
    let cells = BASES[shape];
    for (let flip = 0; flip < 2; flip++) {
        for (let turn = 0; turn < 4; turn++) {
            const norm = normalizeCells(cells);
            const key = keyOf(norm);
            if (!seen.has(key)) {
                seen.add(key);
                ORIENTS.push({ code, cells: norm, w: Math.max(...norm.map(c => c[0])) + 1, h: Math.max(...norm.map(c => c[1])) + 1 });
                SHAPE_BY_KEY.set(key, code);
            }
            cells = cells.map(([x, y]) => [-y, x]);
        }
        cells = cells.map(([x, y]) => [-x, y]);
    }
});

// 4マス（マスの番号）の形：L・I・T・S の番号。テトロミノでなければ -1（O の形も -1）
export function shapeOfCells(cells, size) {
    if (cells.length !== 4) return -1;
    const xy = cells.map(c => [c % size, Math.floor(c / size)]);
    const code = SHAPE_BY_KEY.get(keyOf(normalizeCells(xy)));
    return code === undefined ? -1 : code;
}

// ---- 盤の形・領域・置き方 ----

const geometryCache = new Map();
export function geometry(size) {
    if (!geometryCache.has(size)) {
        const n = size * size;
        const nb = Array.from({ length: n }, (_, i) => {
            const r = Math.floor(i / size);
            const c = i % size;
            const list = [];
            if (r > 0) list.push(i - size);
            if (c > 0) list.push(i - 1);
            if (c < size - 1) list.push(i + 1);
            if (r < size - 1) list.push(i + size);
            return list;
        });
        // blocks[i]：マス i をふくむ 2×2 の4マス
        const blocks = Array.from({ length: n }, () => []);
        for (let y = 0; y < size - 1; y++) {
            for (let x = 0; x < size - 1; x++) {
                const b = [y * size + x, y * size + x + 1, (y + 1) * size + x, (y + 1) * size + x + 1];
                b.forEach(c => blocks[c].push(b));
            }
        }
        geometryCache.set(size, { n, nb, blocks });
    }
    return geometryCache.get(size);
}

// 領域ごとの、領域の中に収まる4マスのつながりの置き方：{ id, region, code, cells（昇順）, set }
export function placementsOf(size, regions) {
    const regionCount = Math.max(...regions) + 1;
    const lists = Array.from({ length: regionCount }, () => []);
    let id = 0;
    for (const o of ORIENTS) {
        for (let y0 = 0; y0 + o.h <= size; y0++) {
            for (let x0 = 0; x0 + o.w <= size; x0++) {
                const cells = o.cells.map(([dx, dy]) => (y0 + dy) * size + x0 + dx).sort((a, b) => a - b);
                const r = regions[cells[0]];
                if (cells.every(c => regions[c] === r)) lists[r].push({ id: id++, region: r, code: o.code, cells, set: new Set(cells) });
            }
        }
    }
    return lists;
}

const contexts = new WeakMap();
// 問題ごとの下ごしらえ（置き方・領域のマス・となりあう領域）。puzzle の中身は変えない前提
export function context(puzzle) {
    let ctx = contexts.get(puzzle);
    if (!ctx) {
        const { size, regions } = puzzle;
        const g = geometry(size);
        const count = Math.max(...regions) + 1;
        const cells = Array.from({ length: count }, () => []);
        regions.forEach((r, i) => cells[r].push(i));
        const adjacent = Array.from({ length: count }, () => new Set());
        regions.forEach((r, i) => g.nb[i].forEach(j => { if (regions[j] !== r) adjacent[r].add(regions[j]); }));
        ctx = { size, g, n: size * size, count, regionCells: cells, adjacent: adjacent.map(s => [...s]), cand: placementsOf(size, regions), pairs: new Map() };
        contexts.set(puzzle, ctx);
    }
    return ctx;
}

// ---- 解の数え上げ ----

const connectedAll = (g, cells, passable) => {
    // cells のすべてが、passable なマスをたどってつながっているか
    if (!cells.length) return true;
    const seen = new Uint8Array(g.n);
    const stack = [cells[0]];
    seen[cells[0]] = 1;
    let reached = 0;
    while (stack.length) {
        const c = stack.pop();
        if (passable[c] === 2) reached++;
        for (const nn of g.nb[c]) if (!seen[nn] && passable[nn]) { seen[nn] = 1; stack.push(nn); }
    }
    return reached === cells.length;
};

/**
 * 解を数える（limit まで）。{ count, cells（1つ目の解の、塗るマスの番号の昇順。なければ null）}
 * 領域ごとに置き方を選び、置いたものとぶつかる置き方を減らしながら、いちばん候補の少ない領域から決めていく。つながりは、途中でも「つながれない」を見つけたら戻る
 */
export function countSolutions(puzzle, limit = 2) {
    const { size, regions } = puzzle;
    const g = geometry(size);
    const n = g.n;
    const count0 = Math.max(...regions) + 1;
    const cand = placementsOf(size, regions);
    if (cand.some(c => c.length === 0)) return { count: 0, cells: null };

    const shape = new Int8Array(n).fill(-1);
    const tmp = new Uint8Array(n);
    const assigned = new Array(count0).fill(false);
    let left = count0;
    let count = 0;
    let found = null;

    const fits = (p) => {
        for (const c of p.cells) for (const nn of g.nb[c]) if (shape[nn] === p.code) return false;
        for (const c of p.cells) tmp[c] = 1;
        let ok = true;
        outer: for (const c of p.cells) {
            for (const b of g.blocks[c]) {
                if (b.every(x => tmp[x] || shape[x] >= 0)) { ok = false; break outer; }
            }
        }
        for (const c of p.cells) tmp[c] = 0;
        return ok;
    };

    const shadedCells = () => {
        const list = [];
        for (let i = 0; i < n; i++) if (shape[i] >= 0) list.push(i);
        return list;
    };

    const dfs = () => {
        if (count >= limit) return;
        if (left === 0) {
            const cells = shadedCells();
            const pass = new Uint8Array(n);
            cells.forEach(c => { pass[c] = 2; });
            if (connectedAll(g, cells, pass)) {
                count++;
                if (!found) found = cells;
            }
            return;
        }
        const poss = new Uint8Array(n);
        for (let i = 0; i < n; i++) if (shape[i] >= 0) poss[i] = 2;
        let best = -1;
        const lists = new Array(count0);
        for (let r = 0; r < count0; r++) {
            if (assigned[r]) continue;
            const list = cand[r].filter(fits);
            if (!list.length) return;
            lists[r] = list;
            for (const p of list) for (const c of p.cells) if (!poss[c]) poss[c] = 1;
            if (best < 0 || list.length < lists[best].length) best = r;
        }
        if (left < count0) {
            const shaded = shadedCells();
            const seen = new Uint8Array(n);
            const stack = [shaded[0]];
            seen[shaded[0]] = 1;
            let reached = 0;
            while (stack.length) {
                const c = stack.pop();
                if (poss[c] === 2) reached++;
                for (const nn of g.nb[c]) if (!seen[nn] && poss[nn]) { seen[nn] = 1; stack.push(nn); }
            }
            if (reached !== shaded.length) return;
            for (let r = 0; r < count0; r++) {
                if (assigned[r]) continue;
                if (!lists[r].some(p => p.cells.some(c => seen[c]))) return;
            }
        }
        assigned[best] = true;
        left--;
        for (const p of lists[best]) {
            for (const c of p.cells) shape[c] = p.code;
            dfs();
            for (const c of p.cells) shape[c] = -1;
            if (count >= limit) break;
        }
        left++;
        assigned[best] = false;
    };
    dfs();
    return { count, cells: found };
}

const solutionCache = new WeakMap();
// 答えの「塗るマス」（真偽の配列）。解がなければ null
export function solutionShaded(puzzle) {
    if (!solutionCache.has(puzzle)) {
        const { cells } = countSolutions(puzzle, 1);
        let shaded = null;
        if (cells) {
            shaded = new Array(puzzle.size * puzzle.size).fill(false);
            cells.forEach(c => { shaded[c] = true; });
        }
        solutionCache.set(puzzle, shaded);
    }
    return solutionCache.get(puzzle);
}

// ---- 判定 ----

// まちがいの理由。いくつも破っているときは、上のものから1つだけ言う
const REASONS = {
    square: '2×2 の4マスが、全部塗られています',
    same: '同じ形が、辺で隣りあっています',
    over: '1つの領域に、5マス以上塗っています',
    shape: 'この領域の塗り方は、4マスの形になりません',
    apart: '塗ったマスが、全部はつながっていません'
};

/**
 * 今の塗り方を判定する。{ solved, errors（まちがいのマスの番号）, regionShapes（領域ごとの形の番号。4マス塗ってテトロミノなら。なければ -1）, reason }
 * reason は、まちがいがあるときに、破っている決まりを1つだけ言う文（なければ null）
 * まちがい：塗りすぎ・どの置き方にも合わない塗り方の領域／2×2 に塗ったマス／同じ形が辺で隣りあうマス／全部の領域が決まったのにつながらない塗ったマス
 */
export function judge(puzzle, state) {
    const ctx = context(puzzle);
    const { g, n, count, regionCells, cand } = ctx;
    const { regions } = puzzle;
    const shaded = state.marks.map(m => m === SHADE);
    const errors = new Set();
    const broken = new Set(); // 破っている決まりの名前（REASONS の鍵）
    const regionShapes = new Array(count).fill(-1);
    let done = 0;
    for (let r = 0; r < count; r++) {
        const mine = regionCells[r].filter(c => shaded[c]);
        if (mine.length === 4) {
            const code = shapeOfCells(mine, puzzle.size);
            if (code >= 0) { regionShapes[r] = code; done++; continue; }
        }
        if (mine.length > 4 || (mine.length > 0 && !cand[r].some(p => mine.every(c => p.set.has(c))))) {
            broken.add(mine.length > 4 ? 'over' : 'shape');
            mine.forEach(c => errors.add(c));
        }
    }
    for (let c = 0; c < n; c++) {
        if (!shaded[c]) continue;
        for (const b of g.blocks[c]) if (b.every(x => shaded[x])) { broken.add('square'); b.forEach(x => errors.add(x)); }
        for (const nn of g.nb[c]) {
            const a = regions[c];
            const b = regions[nn];
            if (a !== b && shaded[nn] && regionShapes[a] >= 0 && regionShapes[a] === regionShapes[b]) { broken.add('same'); errors.add(c); errors.add(nn); }
        }
    }
    if (done === count) {
        const cells = [];
        shaded.forEach((s, i) => { if (s) cells.push(i); });
        // つながりを成分ごとに調べ、いちばん大きい成分以外をまちがいにする
        const comp = new Int32Array(n).fill(-1);
        const sizes = [];
        for (const start of cells) {
            if (comp[start] >= 0) continue;
            const id = sizes.length;
            let total = 0;
            const stack = [start];
            comp[start] = id;
            while (stack.length) {
                const c = stack.pop();
                total++;
                for (const nn of g.nb[c]) if (shaded[nn] && comp[nn] < 0) { comp[nn] = id; stack.push(nn); }
            }
            sizes.push(total);
        }
        if (sizes.length > 1) {
            const main = sizes.indexOf(Math.max(...sizes));
            cells.forEach(c => { if (comp[c] !== main) errors.add(c); });
            broken.add('apart');
        }
    }
    const list = [...errors].sort((a, b) => a - b);
    const rule = Object.keys(REASONS).find(key => broken.has(key));
    return { solved: done === count && list.length === 0, errors: list, regionShapes, reason: rule ? REASONS[rule] : null };
}

// ---- 理屈で決まるマス（ヒント） ----

// 今の印と合う置き方だけを残す
function domainsFrom(puzzle, marks) {
    const { count, regionCells, cand } = context(puzzle);
    return Array.from({ length: count }, (_, r) => {
        const mine = regionCells[r].filter(c => marks[c] === SHADE);
        return cand[r].filter(p => mine.every(c => p.set.has(c)) && !p.cells.some(c => marks[c] === MARK));
    });
}

// 2つの置き方が両立するか（同じ形が辺で隣りあわない・2×2 にならない）
function compatible(ctx, p, q) {
    const key = p.id < q.id ? `${p.id}:${q.id}` : `${q.id}:${p.id}`;
    let value = ctx.pairs.get(key);
    if (value === undefined) {
        value = true;
        if (p.code === q.code) {
            for (const c of p.cells) {
                if (ctx.g.nb[c].some(nn => q.set.has(nn))) { value = false; break; }
            }
        }
        if (value) {
            outer: for (const c of p.cells) {
                for (const b of ctx.g.blocks[c]) {
                    if (b.every(x => p.set.has(x) || q.set.has(x))) { value = false; break outer; }
                }
            }
        }
        ctx.pairs.set(key, value);
    }
    return value;
}

// となりあう領域どうしで両立しない置き方を取り除く。矛盾（空になる領域）があれば false
function pairwise(ctx, doms) {
    let changed = true;
    while (changed) {
        changed = false;
        for (let a = 0; a < ctx.count; a++) {
            for (const b of ctx.adjacent[a]) {
                const keep = doms[a].filter(p => doms[b].some(q => compatible(ctx, p, q)));
                if (keep.length !== doms[a].length) { doms[a] = keep; changed = true; }
                if (!keep.length) return false;
            }
        }
    }
    return true;
}

// 塗るマスは全部つながる：ほかの領域の塗れるマスとつなげないような置き方を取り除く
function connectivity(ctx, doms) {
    const { g, n, count } = ctx;
    let changed = false;
    const possible = Array.from({ length: count }, () => new Set());
    doms.forEach((list, r) => list.forEach(p => p.cells.forEach(c => possible[r].add(c))));
    for (let r = 0; r < count; r++) {
        if (!doms[r].length) return null;
        const keep = doms[r].filter(p => {
            const pass = new Uint8Array(n);
            for (let o = 0; o < count; o++) {
                if (o === r) continue;
                possible[o].forEach(c => { pass[c] = 1; });
            }
            p.cells.forEach(c => { pass[c] = 2; });
            const seen = new Uint8Array(n);
            const stack = [p.cells[0]];
            seen[p.cells[0]] = 1;
            while (stack.length) {
                const c = stack.pop();
                for (const nn of g.nb[c]) if (!seen[nn] && pass[nn]) { seen[nn] = 1; stack.push(nn); }
            }
            for (let o = 0; o < count; o++) {
                if (o === r) continue;
                let ok = false;
                for (const c of possible[o]) if (seen[c]) { ok = true; break; }
                if (!ok) return false;
            }
            return true;
        });
        if (keep.length !== doms[r].length) {
            doms[r] = keep;
            changed = true;
            possible[r] = new Set();
            keep.forEach(p => p.cells.forEach(c => possible[r].add(c)));
        }
        if (!keep.length) return null;
    }
    return changed;
}

// 両立・つながりで、これ以上減らなくなるまで。矛盾なら false
function propagate(ctx, doms) {
    for (let guard = 0; guard < 50; guard++) {
        if (!pairwise(ctx, doms)) return false;
        const changed = connectivity(ctx, doms);
        if (changed === null) return false;
        if (!changed) return true;
    }
    return true;
}

const copyDoms = (doms) => doms.map(list => list.slice());

// 決まった「塗るマス」（どの置き方でも塗るマスで、まだ塗っていないもの）。優先順は領域の小さい番号から、置き方が少ない領域を先に
function forcedShade(ctx, doms, marks) {
    let best = null;
    for (let r = 0; r < ctx.count; r++) {
        const list = doms[r];
        if (!list.length) continue;
        const common = list[0].cells.filter(c => list.every(p => p.set.has(c)) && marks[c] !== SHADE);
        if (common.length && (!best || list.length < best.options)) best = { cell: common[0], region: r, options: list.length };
    }
    return best;
}

/**
 * 理屈で決まる「塗るマス」を1つ探す。{ cell, region, level, options } か、なければ null
 *   level 0  その領域だけで決まる（置き方が、どれもそのマスを通る）
 *   level 1  となりの領域との関係（同じ形が隣りあえない・2×2 にならない）で置き方がしぼられて決まる
 *   level 2  塗ったマスが全部つながることから、置き方がしぼられて決まる
 *   level 3  「この置き方だとすると、ほかが次々に決まって矛盾する」という先読みで決まる
 * options は、そのとき領域に残っていた置き方の数。level 1 には、置き方を減らした隣の領域の番号 neighbors も付く
 */
export function deduceShade(puzzle, marks) {
    const ctx = context(puzzle);
    let doms = domainsFrom(puzzle, marks);
    if (doms.some(l => !l.length)) return null;
    let hit = forcedShade(ctx, doms, marks);
    if (hit) return { ...hit, level: 0 };
    const before = doms.slice();
    if (!pairwise(ctx, doms)) return null;
    hit = forcedShade(ctx, doms, marks);
    if (hit) {
        const r = hit.region;
        const removed = before[r].filter(p => !doms[r].includes(p));
        const neighbors = ctx.adjacent[r].filter(b => removed.some(p => !doms[b].some(q => compatible(ctx, p, q))));
        return { ...hit, level: 1, neighbors };
    }
    if (!propagate(ctx, doms)) return null;
    hit = forcedShade(ctx, doms, marks);
    if (hit) return { ...hit, level: 2 };
    // 先読み：ある領域の置き方を1つ仮に決めて、矛盾すればその置き方を捨てる
    for (let guard = 0; guard < 30; guard++) {
        let removed = false;
        for (let r = 0; r < ctx.count; r++) {
            if (doms[r].length <= 1) continue;
            for (const p of doms[r].slice()) {
                const trial = copyDoms(doms);
                trial[r] = [p];
                if (!propagate(ctx, trial)) {
                    doms[r] = doms[r].filter(q => q !== p);
                    removed = true;
                }
            }
            if (removed) break;
        }
        if (!removed) break;
        if (!propagate(ctx, doms)) return null;
        hit = forcedShade(ctx, doms, marks);
        if (hit) return { ...hit, level: 3 };
    }
    return null;
}

// ---- 問題を作る（あらかじめ作る用。scripts/make-bank.mjs が使う） ----

// 塗るマスの形をランダムに作る：つながって、2×2 がなく、同じ形が辺で隣りあわない
export function growTetrominoes(random, size, want) {
    const g = geometry(size);
    const n = size * size;
    const shape = new Int8Array(n).fill(-1);
    const owner = new Int16Array(n).fill(-1);
    const placed = [];
    const all = [];
    for (const o of ORIENTS) {
        for (let y0 = 0; y0 + o.h <= size; y0++) {
            for (let x0 = 0; x0 + o.w <= size; x0++) {
                all.push({ code: o.code, cells: o.cells.map(([dx, dy]) => (y0 + dy) * size + x0 + dx) });
            }
        }
    }
    const valid = (p, first) => {
        if (p.cells.some(c => shape[c] >= 0)) return false;
        let touch = first;
        const mine = new Set(p.cells);
        for (const c of p.cells) {
            for (const nn of g.nb[c]) {
                if (shape[nn] >= 0) {
                    touch = true;
                    if (shape[nn] === p.code) return false;
                }
            }
            for (const b of g.blocks[c]) if (b.every(x => mine.has(x) || shape[x] >= 0)) return false;
        }
        return touch;
    };
    while (placed.length < want) {
        const options = all.filter(p => valid(p, placed.length === 0));
        if (!options.length) return null;
        // 盤のすみずみに広がるよう、すでに塗ったマスから遠いところのある置き方を少し好む
        const p = options[randomInt(random, options.length)];
        const index = placed.length;
        for (const c of p.cells) { shape[c] = p.code; owner[c] = index; }
        placed.push(p);
    }
    return placed;
}

// 塗るマスのまわりに、領域を広げて盤を埋める
export function growRegions(random, size, placed, maxSize, thick = 0.12) {
    const g = geometry(size);
    const n = size * size;
    const regions = new Array(n).fill(-1);
    const sizes = placed.map(() => 4);
    placed.forEach((p, r) => p.cells.forEach(c => { regions[c] = r; }));
    let free = n - placed.length * 4;
    let guard = 0;
    while (free > 0 && guard++ < 10000) {
        const order = shuffle(placed.map((_, r) => r), random).filter(r => sizes[r] < maxSize);
        if (!order.length) return null;
        let grew = false;
        for (const r of order) {
            // 細長い領域（置き方が少ない）を好む：領域のなかに隣のマスが1つだけのマスを、よく選ぶ
            const frontier = [];
            const any = [];
            for (let c = 0; c < n; c++) {
                if (regions[c] !== r) continue;
                for (const nn of g.nb[c]) {
                    if (regions[nn] >= 0) continue;
                    any.push(nn);
                    const inside = g.nb[nn].filter(x => regions[x] === r).length;
                    if (inside === 1 || random() < thick) frontier.push(nn);
                }
            }
            const pool = frontier.length ? frontier : any;
            if (!pool.length) continue;
            const c = pool[randomInt(random, pool.length)];
            regions[c] = r;
            sizes[r]++;
            free--;
            grew = true;
            if (free === 0) break;
        }
        if (!grew) return null;
    }
    return free === 0 ? regions : null;
}

const regionStaysConnected = (g, regions, cell) => {
    const r = regions[cell];
    const rest = [];
    regions.forEach((x, i) => { if (x === r && i !== cell) rest.push(i); });
    if (!rest.length) return false;
    const seen = new Set([rest[0]]);
    const stack = [rest[0]];
    while (stack.length) {
        const c = stack.pop();
        for (const nn of g.nb[c]) if (nn !== cell && regions[nn] === r && !seen.has(nn)) { seen.add(nn); stack.push(nn); }
    }
    return seen.size === rest.length;
};

// 理屈（置き方の両立とつながり）だけで絞った後に残る置き方の数の合計。領域の数と同じなら、理屈だけで全部決まる
export function ambiguity(puzzle) {
    const ctx = context(puzzle);
    const doms = domainsFrom(puzzle, new Array(ctx.n).fill(0));
    if (doms.some(l => !l.length)) return Infinity;
    if (!propagate(ctx, doms)) return Infinity;
    return doms.reduce((sum, l) => sum + l.length, 0);
}

/**
 * 解が1つの問題を作る（random は [0,1) の乱数の関数）。作れなければ null
 * 先に答え（つながった4マスの形）を作って、そのまわりに領域を広げる。そのあと、領域の境のマスを隣の領域に移して、
 * 理屈で絞ったあとに残る置き方（ambiguity）が減る向きに（焼きなましで）直していき、解が1つになったら終わる
 */
export function createPuzzle(random, { size, regions: want }, { tries = 8, moves = 14000 } = {}) {
    const g = geometry(size);
    for (let attempt = 0; attempt < tries; attempt++) {
        const placed = growTetrominoes(random, size, want);
        if (!placed) continue;
        const regions = growRegions(random, size, placed, Math.ceil((size * size) / want * 1.7));
        if (!regions) continue;
        const locked = new Set(placed.flatMap(p => p.cells));
        let current = ambiguity({ size, regions });
        for (let step = 0; step < moves; step++) {
            if (current <= want * 1.6 && countSolutions({ size, regions }, 2).count === 1) return { size, regions };
            const cell = randomInt(random, size * size);
            if (locked.has(cell)) continue;
            const options = g.nb[cell].filter(nn => regions[nn] !== regions[cell]);
            if (!options.length || !regionStaysConnected(g, regions, cell)) continue;
            const from = regions[cell];
            regions[cell] = regions[options[randomInt(random, options.length)]];
            const next = ambiguity({ size, regions });
            // 焼きなまし：はじめは少し悪くなる移しも受け入れ、だんだん厳しくする
            const temperature = 4 * (1 - step / moves) + 0.2;
            if (next <= current || random() < Math.exp((current - next) / temperature)) current = next;
            else regions[cell] = from;
        }
    }
    return null;
}

// ---- 問題の取り出し ----

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
export const encodeRegions = (regions) => regions.map(r => DIGITS[r]).join('');
export const decodeRegions = (text) => [...text].map(ch => DIGITS.indexOf(ch));

// 盤の8通りの向き（回転・裏返し）：新しいマス i が、元のどのマスか
function transformIndex(size, kind, i) {
    const x = i % size;
    const y = Math.floor(i / size);
    const m = size - 1;
    const [sx, sy] = [
        [x, y], [m - y, x], [m - x, m - y], [y, m - x],
        [m - x, y], [y, x], [x, m - y], [m - y, m - x]
    ][kind];
    return sy * size + sx;
}

export function bankSize(difficulty) {
    return BANK[difficulty].length;
}

// これ以上のシードは、問題を足す前の出し方で作る（前からの「続きから」を、同じ問題で開くため。game.js がシードを直す）
export const LEGACY_SEED = 2 ** 31;
const LEGACY_COUNTS = { easy: 28, normal: 24, hard: 15 };
// 理屈だけでは解けず、ヒントが答えを教えることになる元の番号。向きを変えて出す分には使わず、後ろの問題に差し替える
const NEEDS_ANSWER = { easy: [], normal: [0], hard: [5, 7] };

/**
 * 問題を取り出す。シードで、作ってある問題（難しさごと）のどれかを選び、向きを変える
 * シード 0〜（問題の数−1）は、向きを変えない元の問題
 */
export function generate(seed, difficulty) {
    const spec = SPECS[difficulty];
    if (!spec) throw new Error(`難しさがわかりません: ${difficulty}`);
    const list = BANK[difficulty];
    let s = Math.abs(Math.trunc(Number(seed))) || 0;
    const legacy = s >= LEGACY_SEED;
    if (legacy) s -= LEGACY_SEED;
    const count = legacy ? LEGACY_COUNTS[difficulty] : list.length;
    let index = s % count;
    const skip = NEEDS_ANSWER[difficulty].indexOf(index);
    if (!legacy && s >= count && skip >= 0) index = count - 1 - skip;
    const base = decodeRegions(list[index]);
    const kind = Math.floor(s / count) % 8;
    const regions = Array.from({ length: base.length }, (_, i) => base[transformIndex(spec.size, kind, i)]);
    return { size: spec.size, regions };
}

// 領域の隣りあわせから、色の番号（0〜palette-1）を決める（隣りあう領域は別の色。足りなければ最も使われていない色）
export function colorRegions(puzzle, palette = 5) {
    const ctx = context(puzzle);
    const colors = new Array(ctx.count).fill(-1);
    const order = [...ctx.adjacent.keys()].sort((a, b) => ctx.adjacent[b].length - ctx.adjacent[a].length || a - b);
    const use = new Array(palette).fill(0);
    for (const r of order) {
        const taken = new Set(ctx.adjacent[r].map(o => colors[o]));
        let pick = -1;
        for (let k = 0; k < palette; k++) if (!taken.has(k) && (pick < 0 || use[k] < use[pick])) pick = k;
        if (pick < 0) pick = use.indexOf(Math.min(...use));
        colors[r] = pick;
        use[pick]++;
    }
    return colors;
}
