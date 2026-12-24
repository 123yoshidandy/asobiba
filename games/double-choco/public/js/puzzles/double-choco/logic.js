/**
 * ダブルチョコのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：盤面は白と灰色のマスに塗り分けられている。マスの間の線をなぞって、盤面をいくつかのブロックに分ける。
 *         どのブロックも、白いマスのかたまり1つと、灰色のマスのかたまり1つでできている（それぞれ縦横にひとつながり）。
 *         その2つは同じ形・同じ大きさ（回したり裏返したりして重なればよい）。
 *         マスの中の数字は、そのマスがあるブロックの白いマスの数（灰色と同じ）。1つのブロックに数字が複数あることも、ないこともある
 * 問題：{ width, height, colors: [0（白）| 1（灰色）…], clues: [[マス, 数字]…] }（マスは左上から行ごとの番号。clues はマスの順）
 * 状態：{ edges: [辺の番号…] }（引いた境界線。小さい順）
 *       辺は、マスとマスの間の線。盤面の外のふちは含まない
 *         上下に並ぶマスの間（横線）：(行 r と r+1 の間, 列 c) → r * width + c            （r は 0〜height-2）
 *         左右に並ぶマスの間（縦線）：(行 r, 列 c と c+1 の間) → (height-1) * width + r * (width-1) + c （c は 0〜width-2）
 * 入力：{ edges: [辺の番号…], value: 1 | 0, rule: RULE }（1 でその辺に線を引き、0 で消す。rule は決まりの版）
 *
 * 引いた線で区切られたつながりを「領域」、決まりを満たした領域を「ブロック」と呼ぶ
 * 盤面のマスの数は、白と灰色を同数にできるよう、偶数にする（5×6・7×8・9×10）
 */

import { createRandom, randomInt, shuffle } from '../../random.js';
import POOL from './pool.js';

export const SIZES = { easy: [5, 6], normal: [7, 8], hard: [9, 10] }; // [幅, 高さ]

// 決まりの版。入力に付けて記録する。「続きから」はシードから問題を作り直して記録の入力を当てるので、
// 問題の入れ替わった前の版（「白と灰色が同じ数」だけの決まり。rule がない）の記録は、別の問題に線を引くことになる。
// 版の合わない入力は断るので、前の版の解きかけは再生できない保存としてよけられる
export const RULE = 2;

export const WHITE = 0;
export const GRAY = 1;

// ---------- 辺の番号 ----------

export const horizontalCount = (puzzle) => (puzzle.height - 1) * puzzle.width;
export const edgeCount = (puzzle) => horizontalCount(puzzle) + puzzle.height * (puzzle.width - 1);

// 点（0〜width, 0〜height。左上が 0, 0）から点への辺の番号。盤面のふちの上や、つながっていない点なら -1
export function edgeBetween(puzzle, x1, y1, x2, y2) {
    const { width: w, height: h } = puzzle;
    if (y1 === y2 && Math.abs(x1 - x2) === 1) {
        const x = Math.min(x1, x2);
        return y1 >= 1 && y1 <= h - 1 && x >= 0 && x < w ? (y1 - 1) * w + x : -1;
    }
    if (x1 === x2 && Math.abs(y1 - y2) === 1) {
        const y = Math.min(y1, y2);
        return x1 >= 1 && x1 <= w - 1 && y >= 0 && y < h ? horizontalCount(puzzle) + y * (w - 1) + (x1 - 1) : -1;
    }
    return -1;
}

// 辺の両端の点 [x1, y1, x2, y2]
export function edgeEnds(puzzle, edge) {
    const { width: w } = puzzle;
    const nh = horizontalCount(puzzle);
    if (edge < nh) {
        const r = Math.floor(edge / w);
        const c = edge % w;
        return [c, r + 1, c + 1, r + 1];
    }
    const k = edge - nh;
    const r = Math.floor(k / (w - 1));
    const c = k % (w - 1);
    return [c + 1, r, c + 1, r + 1];
}

// 辺をはさむ2つのマス
export function edgeCells(puzzle, edge) {
    const { width: w } = puzzle;
    const nh = horizontalCount(puzzle);
    if (edge < nh) return [edge, edge + w];
    const k = edge - nh;
    const r = Math.floor(k / (w - 1));
    const c = k % (w - 1);
    return [r * w + c, r * w + c + 1];
}

export const isEdgeList = (puzzle, edges) => Array.isArray(edges) && edges.every(e => Number.isInteger(e) && e >= 0 && e < edgeCount(puzzle));

// 領域（マスの並び）の組から、引くべき線（小さい順）：となり合うマスが別の領域にあれば、その間の辺
export function edgesOfGroups(puzzle, groups) {
    const owner = new Int16Array(puzzle.width * puzzle.height).fill(-1);
    groups.forEach((cells, i) => cells.forEach(cell => { owner[cell] = i; }));
    const edges = [];
    for (let e = 0; e < edgeCount(puzzle); e++) {
        const [a, b] = edgeCells(puzzle, e);
        if (owner[a] !== owner[b]) edges.push(e);
    }
    return edges;
}

export function validPuzzle(puzzle) {
    return Boolean(puzzle) && Number.isInteger(puzzle.width) && Number.isInteger(puzzle.height) && puzzle.width >= 1 && puzzle.height >= 1
        && Array.isArray(puzzle.colors) && puzzle.colors.length === puzzle.width * puzzle.height && puzzle.colors.every(c => c === 0 || c === 1)
        && Array.isArray(puzzle.clues) && puzzle.clues.every(clue => Array.isArray(clue) && Number.isInteger(clue[0]) && clue[0] >= 0
            && clue[0] < puzzle.colors.length && Number.isInteger(clue[1]) && clue[1] >= 1);
}

// ---------- 形 ----------

// マス（番号の並び）の形を、左上に寄せた [行, 列] の並びにして、目印の文字列と一緒に返す
function normalForm(points) {
    const top = Math.min(...points.map(p => p[0]));
    const left = Math.min(...points.map(p => p[1]));
    const moved = points.map(([r, c]) => [r - top, c - left]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { key: moved.map(p => p[0] * 100 + p[1]).join(','), points: moved };
}

const TURNS = [
    ([r, c]) => [r, c], ([r, c]) => [c, r], ([r, c]) => [-r, c], ([r, c]) => [c, -r],
    ([r, c]) => [r, -c], ([r, c]) => [-c, r], ([r, c]) => [-r, -c], ([r, c]) => [-c, -r]
];

// 形の、回転・裏返しで変わる向き（最大8通り）。同じ形を何度も調べるので覚えておく
const turnCache = new Map();
function turnsOf(cells, width) {
    const { key, points } = normalForm(cells.map(cell => [Math.floor(cell / width), cell % width]));
    let turns = turnCache.get(key);
    if (!turns) {
        turns = new Map();
        for (const turn of TURNS) {
            const form = normalForm(points.map(turn));
            turns.set(form.key, form.points);
        }
        if (turnCache.size > 20000) turnCache.clear();
        turnCache.set(key, turns);
    }
    return turns;
}

// 2つのかたまりが、回転・裏返しで重なるか
export function sameShape(a, b, width) {
    return a.length === b.length && turnsOf(a, width).has(normalForm(b.map(cell => [Math.floor(cell / width), cell % width])).key);
}

// マスごとの、上下左右のマス
const neighborCache = new Map();
function neighborsOf(width, height) {
    const key = width * 1000 + height;
    if (!neighborCache.has(key)) {
        neighborCache.set(key, Array.from({ length: width * height }, (_, cell) => {
            const r = Math.floor(cell / width);
            const c = cell % width;
            const list = [];
            if (r > 0) list.push(cell - width);
            if (c > 0) list.push(cell - 1);
            if (c < width - 1) list.push(cell + 1);
            if (r < height - 1) list.push(cell + width);
            return list;
        }));
    }
    return neighborCache.get(key);
}

// マスの並びが、縦横にひとつながりか
function connected(cells, neighbors) {
    const rest = new Set(cells);
    const queue = [cells[0]];
    rest.delete(cells[0]);
    for (const cell of queue) for (const next of neighbors[cell]) if (rest.delete(next)) queue.push(next);
    return cells.length > 0 && !rest.size;
}

// ---------- 領域 ----------

// 引いた線で区切られた領域。{ cells, whites, grays, clues（入っている数字の番号）}
export function regionsOf(puzzle, edges) {
    const { width: w, height: h, colors, clues } = puzzle;
    const drawn = new Set(edges);
    const nh = horizontalCount(puzzle);
    const owner = new Int16Array(w * h).fill(-1);
    const clueAt = new Int16Array(w * h).fill(-1);
    clues.forEach(([cell], k) => { clueAt[cell] = k; });
    const regions = [];
    for (let start = 0; start < w * h; start++) {
        if (owner[start] >= 0) continue;
        const id = regions.length;
        const cells = [start];
        owner[start] = id;
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            const r = Math.floor(cell / w);
            const c = cell % w;
            const next = [];
            if (r > 0 && !drawn.has((r - 1) * w + c)) next.push(cell - w);
            if (r < h - 1 && !drawn.has(r * w + c)) next.push(cell + w);
            if (c > 0 && !drawn.has(nh + r * (w - 1) + c - 1)) next.push(cell - 1);
            if (c < w - 1 && !drawn.has(nh + r * (w - 1) + c)) next.push(cell + 1);
            for (const x of next) if (owner[x] < 0) { owner[x] = id; cells.push(x); }
        }
        const grays = cells.reduce((sum, x) => sum + colors[x], 0);
        regions.push({ cells, whites: cells.length - grays, grays, clues: cells.filter(x => clueAt[x] >= 0).map(x => clueAt[x]) });
    }
    return { regions, owner };
}

// 領域が、そのままでブロックになっていない理由。なっていれば null
//   'count' 白と灰色の数がちがう・'small' 白が数字より少ない・'apart' 同じ色のマスが離れている・'shape' 2つの形がちがう・'big' 白が数字より多い
export function regionProblem(puzzle, region) {
    if (region.whites !== region.grays) return 'count';
    if (region.clues.some(k => puzzle.clues[k][1] > region.whites)) return 'small';
    const neighbors = neighborsOf(puzzle.width, puzzle.height);
    const whites = region.cells.filter(cell => puzzle.colors[cell] === WHITE);
    const grays = region.cells.filter(cell => puzzle.colors[cell] === GRAY);
    if (!connected(whites, neighbors) || !connected(grays, neighbors)) return 'apart';
    if (!sameShape(whites, grays, puzzle.width)) return 'shape';
    return region.clues.some(k => puzzle.clues[k][1] !== region.whites) ? 'big' : null;
}

export const regionOk = (puzzle, region) => regionProblem(puzzle, region) === null;

// 分け方をすべて試して「直らない」と言い切る領域の大きさの上限（マスの数）。大きい領域まで示すと、答え合わせになってしまう
const SPLIT_CHECK = 16;

// 線をいくら足しても直らない領域か：白と灰色の数がちがう（分けても、部分がどれも同数なら合計も同数になる）、
// 白いマスの数より大きい数字がある（その数字のあるブロックには、白がその数だけ要る）、
// または、小さい領域で、どう分けても全部をブロックにできない
export function regionHopeless(puzzle, region, problem = regionProblem(puzzle, region)) {
    if (problem === null) return false;
    if (problem === 'count' || problem === 'small') return true;
    if (region.cells.length > SPLIT_CHECK) return false;
    const { blocks, complete } = candidateBlocks(puzzle, { within: region.cells });
    if (!complete) return false;
    const { count } = cover(puzzle.width * puzzle.height, region.cells, blocks, 1);
    return count === 0;
}

const REASONS = {
    count: '白と灰色のマスの数がちがう所があります',
    small: '白いマスが、数字より少ない所があります',
    shape: '白と灰色の形がちがう所があります',
    big: '白いマスが、数字より多い所があります',
    split: '白と灰色を同じ形に分けられない所があります',
    extra: 'ブロックの中に、余った線があります'
};
// まだ分ければ直るかもしれない所の一言（赤くはしない）
const SOFT_REASONS = {
    shape: '点線の所は、白と灰色の形がちがいます',
    big: '点線の所は、白いマスが数字より多いです'
};

// 盤面を調べる。{ solved, errors, reason, regions, watch, soft }
//   errors  赤くするもの：マスの番号と、余った線の { edge: 辺の番号 }
//   reason  赤い所の理由の一言（赤がなければ ''）
//   watch   白と灰色がかたまり1つずつで、分け終わったように見えるのに決まりに合わない領域のマス（まだ分けて直せるので赤くしない）
//   soft    watch の理由の一言
// 赤くするのは、線をいくら足しても直らない、盤面の半分以下の領域だけ（ある領域が合わないと、残りの大きな領域も合わなくなるが、そちらは原因ではない）
// 余った線は、ほかがすべて正しいときだけ示す
export function inspect(puzzle, edges) {
    const { regions, owner } = regionsOf(puzzle, edges);
    const half = puzzle.width * puzzle.height / 2;
    const errors = [];
    const watch = [];
    let reason = '';
    let soft = '';
    let allOk = true;
    for (const region of regions) {
        const problem = regionProblem(puzzle, region);
        region.ok = problem === null;
        if (region.ok) continue;
        allOk = false;
        if (region.cells.length > half) continue;
        if (regionHopeless(puzzle, region, problem)) {
            errors.push(...region.cells);
            reason ||= REASONS[problem] ?? REASONS.split;
        } else if (SOFT_REASONS[problem]) {
            watch.push(...region.cells);
            soft ||= SOFT_REASONS[problem];
        }
    }
    errors.sort((a, b) => a - b);
    if (allOk) {
        for (const edge of edges) {
            const [a, b] = edgeCells(puzzle, edge);
            if (owner[a] === owner[b]) { errors.push({ edge }); reason = REASONS.extra; }
        }
    }
    return { solved: allOk && !errors.length, errors, reason, regions, watch, soft };
}

// ---------- 解く ----------

// ブロックの候補を並べる手間の上限（白いかたまりの数）と、当てはめの手間の上限。超えたら、数えきれないものとして扱う
const SHAPE_LIMIT = 60000;
const NODE_LIMIT = 200000;

// 置けるブロックをすべて並べる。{ blocks: [マスの並び…], complete（並べきれたか）}
// 白いかたまりを、同じ色のつながりの中で1マスずつ広げて作り、それと同じ形の灰色のかたまりを、となりに置けるだけ置く
//   within  この中だけで考えるマスの並び（なければ盤面の全部）
export function candidateBlocks(puzzle, { within = null } = {}) {
    const { width: w, height: h, colors, clues } = puzzle;
    const total = w * h;
    const neighbors = neighborsOf(w, h);
    const free = new Uint8Array(total).fill(within ? 0 : 1);
    within?.forEach(cell => { free[cell] = 1; });
    const clueAt = new Int16Array(total);
    clues.forEach(([cell, n]) => { clueAt[cell] = n; });

    // 同じ色のつながりごとの大きさ
    const lump = new Int16Array(total).fill(-1);
    const lumps = [];
    for (let start = 0; start < total; start++) {
        if (!free[start] || lump[start] >= 0) continue;
        const cells = [start];
        lump[start] = lumps.length;
        for (const cell of cells) {
            for (const next of neighbors[cell]) {
                if (free[next] && lump[next] < 0 && colors[next] === colors[start]) { lump[next] = lumps.length; cells.push(next); }
            }
        }
        lumps.push(cells);
    }

    const blocks = [];
    let work = 0;
    const whites = [];
    const emit = () => {
        if (++work > SHAPE_LIMIT) return;
        const n = whites.length;
        const beside = new Set();
        for (const cell of whites) for (const next of neighbors[cell]) if (free[next] && colors[next] === GRAY && lumps[lump[next]].length >= n) beside.add(next);
        if (!beside.size) return;
        const tried = new Set();
        let turnIndex = 0;
        for (const points of turnsOf(whites, w).values()) {
            turnIndex++;
            for (const target of beside) {
                const tr = Math.floor(target / w);
                const tc = target % w;
                for (const [pr, pc] of points) {
                    const top = tr - pr;
                    const left = tc - pc;
                    const id = ((top + 100) * 1000 + left + 100) * 10 + turnIndex;
                    if (tried.has(id)) continue;
                    tried.add(id);
                    const grays = [];
                    for (const [r, c] of points) {
                        const y = top + r;
                        const x = left + c;
                        const cell = y * w + x;
                        if (y < 0 || x < 0 || y >= h || x >= w || !free[cell] || colors[cell] !== GRAY || (clueAt[cell] && clueAt[cell] !== n)) break;
                        grays.push(cell);
                    }
                    if (grays.length === n) blocks.push([...whites, ...grays]);
                }
            }
        }
    };

    for (const cells of lumps) {
        if (colors[cells[0]] !== WHITE) continue;
        let most = 0;
        for (const cell of cells) for (const next of neighbors[cell]) if (free[next] && colors[next] === GRAY) most = Math.max(most, lumps[lump[next]].length);
        most = Math.min(most, cells.length);
        if (!most) continue;
        for (const start of cells) {
            const seen = new Set([start]);
            const grow = (untried, clue) => {
                if (work > SHAPE_LIMIT) return;
                if (!clue || clue === whites.length) emit();
                if (whites.length >= (clue || most)) return;
                const list = untried.slice();
                while (list.length) {
                    const cell = list.pop();
                    const n = clueAt[cell];
                    if (n && ((clue && n !== clue) || n > most || n < whites.length + 1)) continue;
                    const added = neighbors[cell].filter(next => next > start && free[next] && colors[next] === WHITE && !seen.has(next));
                    added.forEach(next => seen.add(next));
                    whites.push(cell);
                    grow([...list, ...added], clue || n);
                    whites.pop();
                    added.forEach(next => seen.delete(next));
                }
            };
            // どのかたまりも、いちばん番号の小さいマスから始めて1回だけ作る
            if (clueAt[start] > most) continue;
            const first = neighbors[start].filter(next => next > start && free[next] && colors[next] === WHITE);
            first.forEach(next => seen.add(next));
            whites.push(start);
            grow(first, clueAt[start]);
            whites.pop();
        }
    }
    return { blocks, complete: work <= SHAPE_LIMIT };
}

// 引いてある線をまたがないブロックだけを残す
export function uncut(puzzle, blocks, edges) {
    const cut = Array.from({ length: puzzle.width * puzzle.height }, () => []);
    edges.forEach(edge => {
        const [a, b] = edgeCells(puzzle, edge);
        cut[a].push(b);
    });
    return blocks.filter(block => !block.some(cell => cut[cell].some(other => block.includes(other))));
}

// 候補のブロックで、マスを重なりなく埋めつくす分け方を、limit まで数える。{ count, solutions: [ブロックの並び…], complete }
// いつも、入れられる候補がいちばん少ないマスから決める
export function cover(total, cells, blocks, limit = 2, nodeLimit = NODE_LIMIT) {
    const byCell = Array.from({ length: total }, () => []);
    blocks.forEach((block, i) => block.forEach(cell => byCell[cell].push(i)));
    const left = byCell.map(list => list.length); // マスごとの、まだ入れられる候補の数
    const dead = new Uint8Array(blocks.length);
    const filled = new Uint8Array(total);
    const chosen = [];
    const solutions = [];
    let nodes = 0;
    let complete = true;
    const search = () => {
        if (++nodes > nodeLimit) { complete = false; return; }
        let best = -1;
        for (const cell of cells) if (!filled[cell] && (best < 0 || left[cell] < left[best])) best = cell;
        if (best < 0) { solutions.push(chosen.map(i => blocks[i])); return; }
        if (!left[best]) return;
        for (const pick of byCell[best]) {
            if (dead[pick]) continue;
            const killed = [];
            for (const cell of blocks[pick]) {
                filled[cell] = 1;
                for (const other of byCell[cell]) {
                    if (dead[other]) continue;
                    dead[other] = 1;
                    killed.push(other);
                    for (const x of blocks[other]) left[x]--;
                }
            }
            chosen.push(pick);
            search();
            chosen.pop();
            for (const other of killed) { dead[other] = 0; for (const x of blocks[other]) left[x]++; }
            for (const cell of blocks[pick]) filled[cell] = 0;
            if (!complete || solutions.length >= limit) return;
        }
    };
    search();
    return { count: solutions.length, solutions, complete };
}

const allCells = (puzzle) => Array.from({ length: puzzle.width * puzzle.height }, (_, cell) => cell);

// 解の数を、limit まで数える。{ count, solutions: [ブロックの番号の並び（マスごと）…] }。ブロックの大きさに上限はない
// 数えきれなかったら、解が1つとは言えないので limit 個とみなす
export function countSolutions(puzzle, limit = 2) {
    const total = puzzle.width * puzzle.height;
    const { blocks, complete } = candidateBlocks(puzzle);
    const found = cover(total, allCells(puzzle), blocks, limit);
    const solutions = found.solutions.map(list => {
        const ids = new Int16Array(total);
        list.slice().sort((a, b) => Math.min(...a) - Math.min(...b)).forEach((block, i) => block.forEach(cell => { ids[cell] = i; }));
        return ids;
    });
    return { count: complete && found.complete ? found.count : limit, solutions };
}

// ブロックの番号の並び（マスごと）から、ブロックごとのマスの並び
export const groupsOf = (ids) => {
    const groups = [];
    ids.forEach((id, cell) => { (groups[id] ??= []).push(cell); });
    return groups.filter(Boolean);
};

// ---------- 作る ----------

// 難しさごとの作り方
//   sizes   ブロックの片方の色のマスの数の選び方（同じ数を並べるほど出やすい）
//   ones    1マスずつのブロックの数の上限（多いと、見ただけで決まる）
//   merge   白・灰色のつながりの数の、ブロックの数の2倍に対する割合の上限。小さいほど、同じ色のとなり合うブロックが多く、境目を考えさせる
//   clued   数字を残すブロックの割合の下限（解が1つに決まるのに要る数字は、これより多くても残す）
//   most    数字の数の、ブロックの数に対する割合の上限（超えたら作り直す）
const PLANS = {
    easy: { sizes: [2, 2, 3, 3, 4], ones: 2, merge: 0.85, clued: 0.5, most: 0.8 },
    normal: { sizes: [2, 3, 3, 4, 4, 5], ones: 2, merge: 0.75, clued: 0.3, most: 0.6 },
    hard: { sizes: [3, 3, 4, 4, 5, 5, 6], ones: 2, merge: 0.7, clued: 0, most: 0.4 }
};
const LUMP_LIMIT = 14; // 同じ色のつながりの大きさの上限（大きすぎると、作るのにも解くのにも手間がかかる）

// 空いているマス start を含む、大きさ n のでたらめなつながり（作れなければ null）
function randomLump(start, n, empty, neighbors, random) {
    const cells = [start];
    const edge = neighbors[start].filter(next => empty[next]);
    while (cells.length < n) {
        if (!edge.length) return null;
        const cell = edge.splice(randomInt(random, edge.length), 1)[0];
        cells.push(cell);
        for (const next of neighbors[cell]) if (empty[next] && !cells.includes(next) && !edge.includes(next)) edge.push(next);
    }
    return cells;
}

// 同じ形の2つのかたまりを貼り合わせたブロックで、盤面を敷き詰める。[[片方のマス, もう片方のマス]…]（行き詰まったら null）
export function tile(width, height, plan, random) {
    const total = width * height;
    const neighbors = neighborsOf(width, height);
    const empty = new Uint8Array(total).fill(1);
    const pairs = [];
    let ones = 0;
    const freeAround = (cell) => neighbors[cell].filter(next => empty[next]).length;
    // 残りの空きのつながりが、どれも偶数のマスか
    const evenLeft = () => {
        const seen = new Uint8Array(total);
        for (let start = 0; start < total; start++) {
            if (!empty[start] || seen[start]) continue;
            const queue = [start];
            seen[start] = 1;
            for (const cell of queue) for (const next of neighbors[cell]) if (empty[next] && !seen[next]) { seen[next] = 1; queue.push(next); }
            if (queue.length % 2) return false;
        }
        return true;
    };
    for (;;) {
        let start = -1;
        for (let cell = 0; cell < total; cell++) if (empty[cell] && (start < 0 || freeAround(cell) < freeAround(start))) start = cell;
        if (start < 0) return pairs;
        let placed = false;
        for (let tries = 0; tries < 40 && !placed; tries++) {
            const n = tries < 30 ? plan.sizes[randomInt(random, plan.sizes.length)] : tries < 36 ? 2 : 1;
            if (n === 1 && ones >= plan.ones) break;
            const a = randomLump(start, n, empty, neighbors, random);
            if (!a) continue;
            const inA = new Set(a);
            const beside = [...new Set(a.flatMap(cell => neighbors[cell]))].filter(cell => empty[cell] && !inA.has(cell));
            const spots = [];
            for (const points of turnsOf(a, width).values()) {
                for (const target of beside) {
                    for (const [pr, pc] of points) {
                        const top = Math.floor(target / width) - pr;
                        const left = target % width - pc;
                        const b = points.map(([r, c]) => [top + r, left + c]);
                        if (b.every(([r, c]) => r >= 0 && c >= 0 && r < height && c < width && empty[r * width + c] && !inA.has(r * width + c))) {
                            spots.push(b.map(([r, c]) => r * width + c));
                        }
                    }
                }
            }
            for (let k = 0; k < 4 && spots.length && !placed; k++) {
                const b = spots.splice(randomInt(random, spots.length), 1)[0];
                [...a, ...b].forEach(cell => { empty[cell] = 0; });
                if (evenLeft()) {
                    pairs.push([a, b]);
                    if (n === 1) ones++;
                    placed = true;
                } else [...a, ...b].forEach(cell => { empty[cell] = 1; });
            }
        }
        if (!placed) return null;
    }
}

// 同じ色のつながりの数と、いちばん大きいつながり
function lumpStats(width, height, colors) {
    const neighbors = neighborsOf(width, height);
    const seen = new Uint8Array(colors.length);
    let count = 0;
    let biggest = 0;
    for (let start = 0; start < colors.length; start++) {
        if (seen[start]) continue;
        const queue = [start];
        seen[start] = 1;
        for (const cell of queue) for (const next of neighbors[cell]) if (!seen[next] && colors[next] === colors[start]) { seen[next] = 1; queue.push(next); }
        count++;
        biggest = Math.max(biggest, queue.length);
    }
    return { count, biggest };
}

const keyOf = (cells) => cells.slice().sort((a, b) => a - b).join(',');

// 同じシードと難しさなら同じ問題
// 敷き詰めたブロックごとに、どちらのかたまりを白にするかを選ぶ。別解があれば、別解とちがう所のブロックの白と灰色を入れ替えて減らし、
// 残った別解は、数字を足して消す（別解で、そのマスのブロックの大きさがちがえば、数字で別解が消える）。最後に、解が1つのまま数字を減らす
export function buildPuzzle(seed, difficulty = 'normal', { attempts = 2000 } = {}) {
    const level = SIZES[difficulty] ? difficulty : 'normal';
    const plan = PLANS[level];
    const [width, height] = SIZES[level];
    const random = createRandom(seed);
    for (let attempt = 0; attempt < attempts; attempt++) {
        const pairs = tile(width, height, plan, random);
        const puzzle = pairs && paintAndClue(width, height, pairs, plan, random);
        if (puzzle) return puzzle;
    }
    throw new Error('ダブルチョコの問題を作れませんでした');
}

function paintAndClue(width, height, pairs, plan, random) {
    const total = width * height;
    const cells = Array.from({ length: total }, (_, cell) => cell);
    const colors = new Array(total).fill(WHITE);
    const sizeAt = new Int16Array(total);
    const blockAt = new Int16Array(total);
    pairs.forEach(([a, b], i) => [...a, ...b].forEach(cell => { sizeAt[cell] = a.length; blockAt[cell] = i; }));
    const paint = (i, flip) => {
        pairs[i][0].forEach(cell => { colors[cell] = flip ? GRAY : WHITE; });
        pairs[i][1].forEach(cell => { colors[cell] = flip ? WHITE : GRAY; });
    };
    const flips = pairs.map(() => random() < 0.5);
    flips.forEach((flip, i) => paint(i, flip));
    // 塗り方の悪さ：つながりの数の多すぎる分と、大きすぎるつながりのはみ出した分（0 ならよい）
    const badness = () => {
        const { count, biggest } = lumpStats(width, height, colors);
        return Math.max(0, biggest - LUMP_LIMIT) + Math.max(0, count - Math.floor(pairs.length * 2 * plan.merge));
    };
    // 同じ色どうしがよくつながり、大きすぎない塗り方を探す（悪くならない入れ替えだけを受け入れる）
    let bad = badness();
    for (let tries = 0; bad > 0; tries++) {
        if (tries >= 200) return null;
        const i = randomInt(random, pairs.length);
        paint(i, !flips[i]);
        const next = badness();
        if (next <= bad) { flips[i] = !flips[i]; bad = next; } else paint(i, flips[i]);
    }
    const answer = new Set(pairs.map(([a, b]) => keyOf([...a, ...b])));
    const clues = new Map();
    const fits = (block) => block.every(cell => !clues.has(cell) || clues.get(cell) * 2 === block.length);
    // 解いてみて、答えとちがう分け方を返す（なければ null。数えきれなければ undefined）
    const otherOf = (blocks) => {
        const { solutions, complete } = cover(total, cells, blocks.filter(fits), 2, 20000);
        const other = solutions.find(list => list.some(block => !answer.has(keyOf(block))));
        return other ?? (complete ? null : undefined);
    };
    let list = candidateBlocks({ width, height, colors, clues: [] });
    if (!list.complete) return null;
    for (let step = 0; step < 60; step++) {
        const other = otherOf(list.blocks);
        if (other === null) break;
        if (other === undefined) {
            // 別解が多くて数えきれない：まだ数字のないブロックに数字を1つ足して、しぼる
            const open = cells.filter(cell => !pairs[blockAt[cell]].flat().some(x => clues.has(x)));
            if (!open.length) return null;
            const cell = open[randomInt(random, open.length)];
            clues.set(cell, sizeAt[cell]);
            continue;
        }
        const wrong = other.filter(block => !answer.has(keyOf(block)));
        const touched = [...new Set(wrong.flat().map(cell => blockAt[cell]))];
        let fixed = false;
        for (let tries = 0; tries < 6 && !fixed && step < 40; tries++) {
            const i = touched[randomInt(random, touched.length)];
            paint(i, !flips[i]);
            if (!badness()) {
                const next = candidateBlocks({ width, height, colors, clues: [] });
                const keys = next.complete ? new Set(next.blocks.map(keyOf)) : null;
                if (keys && !wrong.every(block => keys.has(keyOf(block)))) {
                    list = next;
                    flips[i] = !flips[i];
                    fixed = true;
                    continue;
                }
            }
            paint(i, flips[i]);
        }
        if (fixed) continue;
        const spots = wrong.flatMap(block => block.filter(cell => sizeAt[cell] * 2 !== block.length));
        if (!spots.length) return null; // 大きさが同じで分け方だけちがう別解は、数字では消えない
        const cell = spots[randomInt(random, spots.length)];
        clues.set(cell, sizeAt[cell]);
    }
    if (otherOf(list.blocks) !== null) return null;
    // 数字を減らす
    for (const cell of shuffle([...clues.keys()], random)) {
        clues.delete(cell);
        if (otherOf(list.blocks) !== null) clues.set(cell, sizeAt[cell]);
    }
    if (clues.size > pairs.length * plan.most) return null;
    // 難しさに合わせて、数字のないブロックに足す
    const clued = new Set([...clues.keys()].map(cell => blockAt[cell]));
    for (const i of shuffle(pairs.map((_, k) => k), random)) {
        if (clued.size >= pairs.length * plan.clued) break;
        if (clued.has(i)) continue;
        const both = pairs[i].flat();
        clues.set(both[randomInt(random, both.length)], pairs[i][0].length);
        clued.add(i);
    }
    return { width, height, colors, clues: [...clues].sort((a, b) => a[0] - b[0]) };
}

// ---------- 問題のプール ----------

// 作ってある問題（pool.js。scripts/make-pool.mjs で作る。どれも解が1つ）を、回転・反転・白と灰色の入れ替えで変えて出す
// 変え方：転置するか・上下を返すか・左右を返すか（8通り）× 白と灰色の入れ替え（2通り）。数字（白のマスの数）は入れ替えでも変わらない
export function transformPuzzle(puzzle, index) {
    const transpose = Boolean(index & 1);
    const flipV = Boolean(index & 2);
    const flipH = Boolean(index & 4);
    const invert = Boolean(index & 8);
    const { width, height } = puzzle;
    const [nw, nh] = transpose ? [height, width] : [width, height];
    const map = (cell) => {
        let r = Math.floor(cell / width);
        let c = cell % width;
        if (transpose) [r, c] = [c, r];
        if (flipV) r = nh - 1 - r;
        if (flipH) c = nw - 1 - c;
        return r * nw + c;
    };
    const colors = new Array(nw * nh);
    puzzle.colors.forEach((color, cell) => { colors[map(cell)] = invert ? 1 - color : color; });
    const clues = puzzle.clues.map(([cell, n]) => [map(cell), n]).sort((a, b) => a[0] - b[0]);
    return { width: nw, height: nh, colors, clues };
}

export const decodePuzzle = ({ width, height, colors, clues }) => ({ width, height, colors: [...colors].map(Number), clues });

// 同じシードと難しさなら同じ問題
export function generate(seed, difficulty = 'normal') {
    const level = SIZES[difficulty] ? difficulty : 'normal';
    const pool = POOL[level];
    if (!pool?.length) return buildPuzzle(seed, level);
    const random = createRandom(seed);
    return transformPuzzle(decodePuzzle(pool[randomInt(random, pool.length)]), randomInt(random, 16));
}
