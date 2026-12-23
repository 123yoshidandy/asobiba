/**
 * タタミバリのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：盤面を、マスの線にそって長方形（正方形も）に分ける。どの長方形にも記号がちょうど1つ入り、
 *         記号が示す形になる（■ は正方形、｜ は縦長（たて＞よこ）、― は横長（よこ＞たて））。
 *         4つの長方形が1点に集まる（十字になる）切り方はできない
 * 問題：{ width, height, clues: [[マス, 記号]…] }（マスは左上から行ごとの番号。マスの順に並ぶ。記号は 's'（■）・'v'（｜）・'h'（―））
 * 状態：{ edges: [辺の番号…] }（引いた境界線。小さい順）
 *       辺は、マスとマスの間の線。盤面の外のふちは含まない
 *         上下に並ぶマスの間（横線）：(行 r と r+1 の間, 列 c) → r * width + c            （r は 0〜height-2）
 *         左右に並ぶマスの間（縦線）：(行 r, 列 c と c+1 の間) → (height-1) * width + r * (width-1) + c （c は 0〜width-2）
 * 入力：{ edges: [辺の番号…], value: 1 | 0 }（1 でその辺に線を引き、0 で消す）
 */

import { createRandom, randomInt } from '../../random.js';

export const SIZES = { easy: 5, normal: 7, hard: 9 };
// 長方形の大きさ（マスの数）の上限
const MAX_AREA = { easy: 6, normal: 8, hard: 9 };

export const SQUARE = 's';
export const TALL = 'v';
export const WIDE = 'h';
export const SYMBOLS = [SQUARE, TALL, WIDE];

// 長方形 [上, 左, 下, 右]（行・列の番号で、下と右も含む）の形
export const shapeOf = ([top, left, bottom, right]) => {
    const rows = bottom - top + 1;
    const cols = right - left + 1;
    return rows === cols ? SQUARE : rows > cols ? TALL : WIDE;
};
export const cellsOf = ([top, left, bottom, right], width) => {
    const cells = [];
    for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) cells.push(r * width + c);
    return cells;
};
export const sameRect = (x, y) => x.length === 4 && y.length === 4 && x.every((v, i) => v === y[i]);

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

// 長方形のふちの辺（盤面のふちは除く）
export function rectEdges(puzzle, [top, left, bottom, right]) {
    const { width: w, height: h } = puzzle;
    const edges = [];
    for (let c = left; c <= right; c++) {
        if (top > 0) edges.push(edgeBetween(puzzle, c, top, c + 1, top));
        if (bottom < h - 1) edges.push(edgeBetween(puzzle, c, bottom + 1, c + 1, bottom + 1));
    }
    for (let r = top; r <= bottom; r++) {
        if (left > 0) edges.push(edgeBetween(puzzle, left, r, left, r + 1));
        if (right < w - 1) edges.push(edgeBetween(puzzle, right + 1, r, right + 1, r + 1));
    }
    return edges;
}

// 長方形の中にある（マスとマスの間の）辺
function innerEdges(puzzle, [top, left, bottom, right]) {
    const edges = [];
    for (let r = top; r <= bottom; r++) for (let c = left; c < right; c++) edges.push(edgeBetween(puzzle, c + 1, r, c + 1, r + 1));
    for (let r = top; r < bottom; r++) for (let c = left; c <= right; c++) edges.push(edgeBetween(puzzle, c, r + 1, c + 1, r + 1));
    return edges;
}

export const isEdgeList = (puzzle, edges) => Array.isArray(edges) && edges.every(e => Number.isInteger(e) && e >= 0 && e < edgeCount(puzzle));

// ---------- 領域 ----------

// 引いた線で区切られた領域。{ cells, rect（長方形なら [上, 左, 下, 右]、そうでなければ null）, clues（入っている記号の番号）}
export function regionsOf(puzzle, edges) {
    const { width: w, height: h, clues } = puzzle;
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
        let minR = h; let maxR = -1; let minC = w; let maxC = -1;
        for (let i = 0; i < cells.length; i++) {
            const cell = cells[i];
            const r = Math.floor(cell / w);
            const c = cell % w;
            minR = Math.min(minR, r); maxR = Math.max(maxR, r); minC = Math.min(minC, c); maxC = Math.max(maxC, c);
            const next = [];
            if (r > 0 && !drawn.has((r - 1) * w + c)) next.push(cell - w);
            if (r < h - 1 && !drawn.has(r * w + c)) next.push(cell + w);
            if (c > 0 && !drawn.has(nh + r * (w - 1) + c - 1)) next.push(cell - 1);
            if (c < w - 1 && !drawn.has(nh + r * (w - 1) + c)) next.push(cell + 1);
            for (const x of next) if (owner[x] < 0) { owner[x] = id; cells.push(x); }
        }
        const isRect = cells.length === (maxR - minR + 1) * (maxC - minC + 1);
        regions.push({ cells, rect: isRect ? [minR, minC, maxR, maxC] : null, clues: cells.filter(x => clueAt[x] >= 0).map(x => clueAt[x]) });
    }
    return { regions, owner };
}

// 領域が、数字（記号）1つの長方形で、記号の形になっているか
export function regionOk(puzzle, region) {
    return region.clues.length === 1 && region.rect !== null && shapeOf(region.rect) === puzzle.clues[region.clues[0]][1];
}

// 4本の線が1点に集まっている点（内側の点）[x, y] の並び
export function crossesOf(puzzle, edges) {
    const { width: w, height: h } = puzzle;
    const drawn = new Set(edges);
    const found = [];
    for (let y = 1; y < h; y++) {
        for (let x = 1; x < w; x++) {
            if ([[x - 1, y, x, y], [x, y, x + 1, y], [x, y - 1, x, y], [x, y, x, y + 1]].every(([a, b, c, d]) => drawn.has(edgeBetween(puzzle, a, b, c, d)))) found.push([x, y]);
        }
    }
    return found;
}

// ---------- 候補 ----------

// 記号ごとの、置ける長方形（記号のマスを含み、形が記号どおりで、ほかの記号を含まない）。左上のマスごとにまとめた表も返す
function buildCandidates(puzzle) {
    const { width: w, height: h, clues } = puzzle;
    const clueAt = new Int16Array(w * h).fill(-1);
    clues.forEach(([cell], k) => { clueAt[cell] = k; });
    const byClue = clues.map(() => []);
    const byOrigin = Array.from({ length: w * h }, () => []);
    for (let top = 0; top < h; top++) {
        for (let left = 0; left < w; left++) {
            for (let bottom = top; bottom < h; bottom++) {
                for (let right = left; right < w; right++) {
                    const rect = [top, left, bottom, right];
                    const cells = cellsOf(rect, w);
                    let found = -1;
                    let many = false;
                    for (const x of cells) {
                        if (clueAt[x] < 0) continue;
                        if (found >= 0) { many = true; break; }
                        found = clueAt[x];
                    }
                    if (many || found < 0 || clues[found][1] !== shapeOf(rect)) continue;
                    const candidate = { rect, cells, clue: found };
                    byClue[found].push(candidate);
                    byOrigin[top * w + left].push(candidate);
                }
            }
        }
    }
    return { byClue, byOrigin };
}

const candidateCache = new Map();
export function candidatesOf(puzzle) {
    const key = JSON.stringify(puzzle);
    if (!candidateCache.has(key)) {
        if (candidateCache.size > 20) candidateCache.delete(candidateCache.keys().next().value);
        candidateCache.set(key, buildCandidates(puzzle));
    }
    return candidateCache.get(key);
}

// ---------- 解く ----------

// 解を limit 個まで数える。solutions は見つけた解（長方形の並び）
export function countSolutions(puzzle, limit = 2, candidates = buildCandidates(puzzle), nodeLimit = 400000) {
    const { width: w, height: h } = puzzle;
    const owner = new Int16Array(w * h).fill(-1);
    const chosen = [];
    const solutions = [];
    let nodes = 0;
    const NODE_LIMIT = nodeLimit;
    // 長方形のまわりの点で、4つの長方形が集まっていないか
    const crossAround = ([top, left, bottom, right]) => {
        for (let y = Math.max(1, top); y <= Math.min(h - 1, bottom + 1); y++) {
            for (let x = Math.max(1, left); x <= Math.min(w - 1, right + 1); x++) {
                const tl = owner[(y - 1) * w + x - 1];
                const tr = owner[(y - 1) * w + x];
                const bl = owner[y * w + x - 1];
                const br = owner[y * w + x];
                if (tl >= 0 && tr >= 0 && bl >= 0 && br >= 0 && tl !== tr && bl !== br && tl !== bl && tr !== br) return true;
            }
        }
        return false;
    };
    const search = (from) => {
        if (solutions.length >= limit || nodes++ > NODE_LIMIT) return;
        let cell = from;
        while (cell < w * h && owner[cell] >= 0) cell++;
        if (cell === w * h) {
            solutions.push(chosen.map(rect => rect.slice()));
            return;
        }
        for (const { rect, cells } of candidates.byOrigin[cell]) {
            if (cells.some(x => owner[x] >= 0)) continue;
            const id = chosen.length;
            cells.forEach(x => { owner[x] = id; });
            if (!crossAround(rect)) {
                chosen.push(rect);
                search(cell + 1);
                chosen.pop();
            }
            cells.forEach(x => { owner[x] = -1; });
            if (solutions.length >= limit) return;
        }
    };
    search(0);
    // 探しきれなかったら、解が1つとは言えないので limit 個とみなす
    const count = nodes > NODE_LIMIT && solutions.length < limit ? limit : solutions.length;
    return { count, solutions };
}

// 長方形の並びから、引くべき線（小さい順）
export function edgesOfRects(puzzle, rects) {
    const set = new Set();
    rects.forEach(rect => rectEdges(puzzle, rect).forEach(e => set.add(e)));
    return [...set].sort((a, b) => a - b);
}

// ---------- 理屈（ヒント） ----------

// これより多くは仮置きをためさない（ヒントで固まらないように）
const MAX_TRIALS = 600;

// どの長方形も通れないマスか、置き方のない記号があれば、そのようす。taken は埋まっているマス
function stuckOf(domains, taken) {
    const reach = new Uint8Array(taken.length);
    for (const [k, list] of domains) {
        if (!list.length) return { clue: k };
        for (const { cells } of list) for (const x of cells) reach[x] = 1;
    }
    for (let x = 0; x < taken.length; x++) if (!taken[x] && !reach[x]) return { cell: x };
    return null;
}

// 置き方が決まった長方形 { k, candidate }。記号の置き方が1つか、そのマスに届く置き方が1つ
function forcedOf(domains, taken) {
    for (const [k, list] of domains) if (list.length === 1) return { k, candidate: list[0] };
    const count = new Uint16Array(taken.length);
    const by = new Array(taken.length);
    for (const [k, list] of domains) {
        for (const candidate of list) for (const x of candidate.cells) { count[x]++; by[x] = { k, candidate, cell: x }; }
    }
    const x = count.findIndex((n, i) => n === 1 && !taken[i]);
    return x < 0 ? null : by[x];
}

// 長方形を置くと、線が十字になる点があるか（lines は、引くと決まっている線）
function makesCross(puzzle, lines, rect) {
    const { width: w, height: h } = puzzle;
    const [top, left, bottom, right] = rect;
    const own = new Set(rectEdges(puzzle, rect));
    const has = (a, b, c, d) => {
        const edge = edgeBetween(puzzle, a, b, c, d);
        return lines.has(edge) || own.has(edge);
    };
    for (let y = Math.max(1, top); y <= Math.min(h - 1, bottom + 1); y++) {
        for (let x = Math.max(1, left); x <= Math.min(w - 1, right + 1); x++) {
            if (has(x - 1, y, x, y) && has(x, y, x + 1, y) && has(x, y - 1, x, y) && has(x, y, x, y + 1)) return true;
        }
    }
    return false;
}

// 十字になる置き方を除く。除けたら { kind: 'cross', why, from }
function dropCross(puzzle, domains, lines) {
    for (const [k, list] of domains) {
        const next = list.filter(o => !makesCross(puzzle, lines, o.rect));
        if (next.length < list.length) {
            domains.set(k, next);
            return { kind: 'cross', why: [], from: [k] };
        }
    }
    return null;
}

// 置き方を減らす理屈を1つ使う。減らせたら { kind, why（根拠のマス）, from（減った記号の番号） }
function narrow(puzzle, domains, taken, lines) {
    // ある記号のどの置き方も通るマスは、ほかの記号は使えない
    for (const [j, list] of domains) {
        const common = list[0].cells.filter(x => list.every(o => o.cells.includes(x)));
        const from = [];
        for (const [k, other] of domains) {
            if (k === j) continue;
            const next = other.filter(o => !o.cells.some(x => common.includes(x)));
            if (next.length < other.length) { domains.set(k, next); from.push(k); }
        }
        if (from.length) return { kind: 'common', why: common, clue: j, from };
    }
    // 1つの記号しか届かないマスは、その記号の長方形が通る
    for (let x = 0; x < taken.length; x++) {
        if (taken[x]) continue;
        const owners = [...domains].filter(([, list]) => list.some(o => o.cells.includes(x)));
        if (owners.length !== 1) continue;
        const [k, list] = owners[0];
        const next = list.filter(o => o.cells.includes(x));
        if (next.length < list.length) { domains.set(k, next); return { kind: 'only', why: [x], clue: k, from: [k] }; }
    }
    return dropCross(puzzle, domains, lines);
}

// 長方形を置いた後の、ほかの記号の置き方と、埋まるマス・引く線
function place(puzzle, domains, taken, lines, k, candidate) {
    const after = taken.slice();
    candidate.cells.forEach(x => { after[x] = 1; });
    const drawn = new Set(lines);
    rectEdges(puzzle, candidate.rect).forEach(e => drawn.add(e));
    const rest = new Map();
    for (const [j, list] of domains) {
        if (j !== k) rest.set(j, list.filter(o => o.cells.every(x => !after[x]) && !makesCross(puzzle, drawn, o.rect)));
    }
    return { domains: rest, taken: after, lines: drawn };
}

// 1つ置くと、どこかが行き詰まる置き方を除く。除けたら { kind: 'dead', why, from }
function dropDead(puzzle, domains, taken, lines) {
    for (const [k, list] of domains) {
        let why = null;
        const next = list.filter((candidate) => {
            const after = place(puzzle, domains, taken, lines, k, candidate);
            const stuck = stuckOf(after.domains, after.taken);
            if (stuck) why = stuck;
            return !stuck;
        });
        if (next.length < list.length) {
            domains.set(k, next);
            return { kind: 'dead', why: why.cell === undefined ? [] : [why.cell], empty: why.clue, from: [k] };
        }
    }
    return null;
}

// 仮に置いて、上の理屈で先へ進めると行き詰まる置き方を1つ除く
function dropByTrial(puzzle, domains, taken, lines, budget) {
    const order = [...domains].sort((a, b) => a[1].length - b[1].length);
    for (const [k, list] of order) {
        for (const candidate of list) {
            if (budget.left-- <= 0) return null;
            let test = place(puzzle, domains, taken, lines, k, candidate);
            let stuck = stuckOf(test.domains, test.taken);
            while (!stuck && test.domains.size) {
                const found = forcedOf(test.domains, test.taken);
                if (found) test = place(puzzle, test.domains, test.taken, test.lines, found.k, found.candidate);
                else if (!narrow(puzzle, test.domains, test.taken, test.lines)) break;
                stuck = stuckOf(test.domains, test.taken);
            }
            if (stuck) {
                domains.set(k, list.filter(o => o !== candidate));
                return { kind: 'trial', why: stuck.cell === undefined ? [] : [stuck.cell], empty: stuck.clue, from: [k] };
            }
        }
    }
    return null;
}

// 次に決まる長方形を理屈で探す。edges は正しく引けている線
// { k（記号の番号）, rect, cell（このマスに届くのがその置き方だけ）, reason（置き方を最後に減らした理屈。はじめから1つなら null） } か null
export function deduceRect(puzzle, edges) {
    const { width: w, height: h } = puzzle;
    const lines = new Set(edges);
    const taken = new Uint8Array(w * h);
    const done = new Set();
    for (const region of regionsOf(puzzle, edges).regions) {
        if (!regionOk(puzzle, region)) continue;
        done.add(region.clues[0]);
        region.cells.forEach(x => { taken[x] = 1; });
    }
    const domains = new Map();
    candidatesOf(puzzle).byClue.forEach((list, k) => {
        if (!done.has(k)) domains.set(k, list.filter(o => o.cells.every(x => !taken[x]) && !innerEdges(puzzle, o.rect).some(e => lines.has(e))));
    });
    const reasons = new Map();
    const budget = { left: MAX_TRIALS };
    while (domains.size && !stuckOf(domains, taken)) {
        const found = forcedOf(domains, taken);
        if (found) {
            const cell = domains.get(found.k).length > 1 ? found.cell : undefined;
            return { k: found.k, rect: found.candidate.rect, cell, reason: reasons.get(found.k) ?? null };
        }
        const step = narrow(puzzle, domains, taken, lines) ?? dropDead(puzzle, domains, taken, lines)
            ?? dropByTrial(puzzle, domains, taken, lines, budget);
        if (!step) break;
        step.from.forEach(k => reasons.set(k, step));
    }
    return null;
}

// ---------- 作る ----------

// 盤面を長方形に分ける（左上から、まだのマスを角にして、入る大きさから選ぶ）。十字ができたら null
function partition(width, height, maxArea, random) {
    const owner = new Int16Array(width * height).fill(-1);
    const rects = [];
    const crossAround = ([top, left, bottom, right]) => {
        for (let y = Math.max(1, top); y <= Math.min(height - 1, bottom + 1); y++) {
            for (let x = Math.max(1, left); x <= Math.min(width - 1, right + 1); x++) {
                const tl = owner[(y - 1) * width + x - 1];
                const tr = owner[(y - 1) * width + x];
                const bl = owner[y * width + x - 1];
                const br = owner[y * width + x];
                if (tl >= 0 && tr >= 0 && bl >= 0 && br >= 0 && tl !== tr && bl !== br && tl !== bl && tr !== br) return true;
            }
        }
        return false;
    };
    for (let cell = 0; cell < width * height; cell++) {
        if (owner[cell] >= 0) continue;
        const r = Math.floor(cell / width);
        const c = cell % width;
        let maxCols = 0;
        while (c + maxCols < width && owner[cell + maxCols] < 0) maxCols++;
        const options = [];
        for (let rows = 1; r + rows <= height; rows++) {
            for (let cols = 1; cols <= maxCols && rows * cols <= maxArea; cols++) options.push([rows, cols]);
        }
        // 正方形は多めに、1マスは少なめに選ぶ
        const weighted = options.flatMap(([rows, cols]) => {
            const copies = rows * cols === 1 ? 1 : rows === cols ? 3 : 2;
            return Array.from({ length: copies }, () => [rows, cols]);
        });
        let placed = false;
        for (let tries = 0; tries < 8 && weighted.length && !placed; tries++) {
            const [rows, cols] = weighted[randomInt(random, weighted.length)];
            const rect = [r, c, r + rows - 1, c + cols - 1];
            const cells = cellsOf(rect, width);
            cells.forEach(x => { owner[x] = rects.length; });
            if (crossAround(rect)) cells.forEach(x => { owner[x] = -1; });
            else { rects.push(rect); placed = true; }
        }
        if (!placed) return null;
    }
    return rects;
}

const puzzleOf = (width, height, rects, spots) => ({
    width,
    height,
    clues: rects.map((rect, i) => [spots[i], shapeOf(rect)]).sort((x, y) => x[0] - y[0])
});

// 長方形の並び（盤面を分けたもの）に、4つの長方形が1点に集まる所があるか
function hasCross(width, height, rects) {
    const owner = new Int16Array(width * height);
    rects.forEach((rect, i) => cellsOf(rect, width).forEach(x => { owner[x] = i; }));
    for (let y = 1; y < height; y++) {
        for (let x = 1; x < width; x++) {
            const tl = owner[(y - 1) * width + x - 1];
            const tr = owner[(y - 1) * width + x];
            const bl = owner[y * width + x - 1];
            const br = owner[y * width + x];
            if (tl !== tr && bl !== br && tl !== bl && tr !== br) return true;
        }
    }
    return false;
}

// 長方形を2つに割る（十字ができない割り方の中から選ぶ）。割れなければ null
function splitRect(width, height, rects, index, random) {
    const [top, left, bottom, right] = rects[index];
    const options = [];
    for (let r = top; r < bottom; r++) options.push([[top, left, r, right], [r + 1, left, bottom, right]]);
    for (let c = left; c < right; c++) options.push([[top, left, bottom, c], [top, c + 1, bottom, right]]);
    for (let i = options.length - 1; i > 0; i--) {
        const j = randomInt(random, i + 1);
        [options[i], options[j]] = [options[j], options[i]];
    }
    for (const [a, b] of options) {
        const next = rects.slice();
        next.splice(index, 1, a, b);
        if (!hasCross(width, height, next)) return next;
    }
    return null;
}

// 同じシードと難しさなら同じ問題。解が1つになるまで、別解と食い違う長方形の記号の位置を置き直し、それでもだめなら長方形を割る
export function generate(seed, difficulty = 'normal') {
    const level = SIZES[difficulty] ? difficulty : 'normal';
    const size = SIZES[level];
    const random = createRandom(seed);
    const pick = (rect) => {
        const cells = cellsOf(rect, size);
        return cells[randomInt(random, cells.length)];
    };
    for (let attempt = 0; attempt < 200; attempt++) {
        let rects = partition(size, size, MAX_AREA[level], random);
        if (!rects) continue;
        let spots = rects.map(pick);
        for (let fix = 0; fix < 40; fix++) {
            const puzzle = puzzleOf(size, size, rects, spots);
            const { count, solutions } = countSolutions(puzzle, 2, undefined, 60000);
            if (count === 1) return puzzle;
            if (solutions.length < 2) break;
            const other = solutions.find(solution => solution.some(rect => !rects.some(x => sameRect(x, rect))));
            if (!other) break;
            const differing = rects.map((rect, i) => i).filter(i => !other.some(rect => sameRect(rect, rects[i])));
            if (fix % 3 === 2) {
                // 食い違う長方形のうち、2マス以上のものを1つ割る
                const big = differing.filter(i => cellsOf(rects[i], size).length >= 2);
                const target = big[randomInt(random, big.length || 1)];
                const split = big.length ? splitRect(size, size, rects, target, random) : null;
                if (split) {
                    rects = split;
                    spots = rects.map((rect, i) => {
                        const old = spots.find(x => cellsOf(rect, size).includes(x));
                        return old !== undefined && !(i === target || i === target + 1) ? old : pick(rect);
                    });
                    continue;
                }
            }
            // 別解に出てこない長方形の記号を、その長方形の中で置き直す
            for (const i of differing.slice(0, 3)) spots[i] = pick(rects[i]);
        }
    }
    throw new Error('タタミバリの問題を作れませんでした');
}

export { innerEdges };
