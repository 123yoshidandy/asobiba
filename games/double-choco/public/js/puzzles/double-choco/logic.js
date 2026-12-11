/**
 * ダブルチョコのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：盤面は白と灰色のマスに塗り分けられている。マスの間の線をなぞって、盤面をいくつかの領域に分ける（長方形でなくてよい）。
 *         どの領域にも、白いマスと灰色のマスが同じ数だけ入る。マスの中の数字は、そのマスがある領域の白いマスの数（灰色と同じ）。
 *         数字のない領域もある
 * 問題：{ width, height, colors: [0（白）| 1（灰色）…], clues: [[マス, 数字]…] }（マスは左上から行ごとの番号。clues はマスの順）
 * 状態：{ edges: [辺の番号…] }（引いた境界線。小さい順）
 *       辺は、マスとマスの間の線。盤面の外のふちは含まない
 *         上下に並ぶマスの間（横線）：(行 r と r+1 の間, 列 c) → r * width + c            （r は 0〜height-2）
 *         左右に並ぶマスの間（縦線）：(行 r, 列 c と c+1 の間) → (height-1) * width + r * (width-1) + c （c は 0〜width-2）
 * 入力：{ edges: [辺の番号…], value: 1 | 0 }（1 でその辺に線を引き、0 で消す）
 *
 * 盤面のマスの数は、白と灰色を同数にできるよう、偶数にする（5×6・7×8・9×10）
 */

import { createRandom, randomInt, shuffle } from '../../random.js';
import POOL from './pool.js';

export const SIZES = { easy: [5, 6], normal: [7, 8], hard: [9, 10] }; // [幅, 高さ]
// 答えの分け方を作るときの、領域の大きさ（マスの数）の上限。遊ぶときの決まりではない（解は、大きさに上限をつけずに数える）
const MAX_AREA = { easy: 6, normal: 8, hard: 8 };
// 数字を付ける領域の割合の下限（答えを1つにするのに必要な数字は、足りなければ足す）
const CLUE_RATIO = { easy: 0.8, normal: 0.5, hard: 0 };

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

// 領域が、白と灰色が同数で、入っている数字がすべてその数になっているか
export function regionOk(puzzle, region) {
    return region.whites === region.grays && region.whites > 0 && region.clues.every(k => puzzle.clues[k][1] === region.whites);
}

// 線をいくら足しても直らない領域か：白と灰色の数がちがう（分けても、部分がどれも同数なら合計も同数になる）、
// または白いマスの数より大きい数字がある（その数字のある部分には、白がその数だけ要る）
export function regionHopeless(puzzle, region) {
    return region.whites !== region.grays || region.clues.some(k => puzzle.clues[k][1] > region.whites);
}

// ---------- 解く ----------

const NODE_LIMIT = 400000;
// 作るときの探索の上限（段階ごとの確かめ・数字を減らす確かめ。どちらも NODE_LIMIT 以内なので、遊ぶときの確かめと食い違わない）
const STEP_NODES = 30000;
const TRIM_NODES = 100000;

// 解の数を、limit まで数える。{ count, solutions: [領域の番号の並び（マスごと）…] }
// 領域は、残ったマスの塊のうち、いちばん小さい塊の（いちばん小さい数字のマス、なければ空きの隣がいちばん少ないマス）を含むつながりを、順に決めていく。
// 数字のある領域は大きさが決まっているので先に決まる。残りの塊は、どれも白と灰色が同数でなければ打ち切る
// 探しきれなかったら、解が1つとは言えないので limit 個とみなす
export function countSolutions(puzzle, limit = 2, nodeLimit = NODE_LIMIT) {
    const { width: w, height: h, colors, clues } = puzzle;
    const total = w * h;
    const clueAt = new Int16Array(total);
    clues.forEach(([cell, n]) => { clueAt[cell] = n; });
    const neighbors = Array.from({ length: total }, (_, cell) => {
        const r = Math.floor(cell / w);
        const c = cell % w;
        const list = [];
        if (r > 0) list.push(cell - w);
        if (c > 0) list.push(cell - 1);
        if (c < w - 1) list.push(cell + 1);
        if (r < h - 1) list.push(cell + w);
        return list;
    });
    const assigned = new Int16Array(total).fill(-1);
    const mark = new Int32Array(total); // 塊の調べ用
    let stamp = 0;
    const solutions = [];
    let nodes = 0;
    let aborted = false;
    let regionCount = 0;

    // 残りのマスの塊を調べる。どれも白と灰色が同数で、数字が白の数以下なら、次に領域を決めるマス（なければ -1。まちがいなら -2）
    const choose = () => {
        stamp++;
        const queue = [];
        let best = -1;
        let bestSize = Infinity;
        for (let start = 0; start < total; start++) {
            if (assigned[start] >= 0 || mark[start] === stamp) continue;
            let whites = 0;
            let grays = 0;
            let biggest = 0;
            let clueCell = -1;
            let tight = -1; // 空きの隣がいちばん少ないマス（数字がないときの選び方）
            let tightFree = 9;
            queue.length = 0;
            queue.push(start);
            mark[start] = stamp;
            for (let i = 0; i < queue.length; i++) {
                const cell = queue[i];
                if (colors[cell]) grays++; else whites++;
                if (clueAt[cell]) {
                    if (clueAt[cell] > biggest) biggest = clueAt[cell];
                    if (clueCell < 0 || clueAt[cell] < clueAt[clueCell]) clueCell = cell;
                }
                let free = 0;
                for (const next of neighbors[cell]) {
                    if (assigned[next] >= 0) continue;
                    free++;
                    if (mark[next] !== stamp) { mark[next] = stamp; queue.push(next); }
                }
                if (free < tightFree) { tightFree = free; tight = cell; }
            }
            if (whites !== grays || biggest > whites) return -2;
            if (queue.length < bestSize) { bestSize = queue.length; best = clueCell >= 0 ? clueCell : tight; }
        }
        return best;
    };

    const search = (anchor) => {
        if (anchor === -1) {
            solutions.push(Int16Array.from(assigned));
            return;
        }
        const region = [anchor];
        const seen = new Uint8Array(total); // この領域を広げるときに、すでに調べたマス（深さごとに別）
        const id = regionCount;
        let whites = colors[anchor] ? 0 : 1;
        let grays = colors[anchor] ? 1 : 0;
        let clueN = clueAt[anchor];
        seen[anchor] = 1;
        assigned[anchor] = id; // 広げている間は、領域のマスも割り当て済みとして扱う

        const emit = () => {
            regionCount++;
            const next = choose();
            if (next !== -2) search(next);
            regionCount--;
        };

        const grow = (untried) => {
            const list = untried.slice();
            while (list.length && !aborted && solutions.length < limit) {
                const u = list.pop();
                if (++nodes > nodeLimit) { aborted = true; return; }
                const gray = colors[u];
                const n = clueAt[u];
                if (n && clueN && n !== clueN) continue;
                const newClue = clueN || n;
                const newWhites = whites + (gray ? 0 : 1);
                const newGrays = grays + (gray ? 1 : 0);
                if (newClue && (newWhites > newClue || newGrays > newClue)) continue;
                const prevClue = clueN;
                region.push(u);
                assigned[u] = id;
                const savedWhites = whites;
                const savedGrays = grays;
                whites = newWhites;
                grays = newGrays;
                clueN = newClue;
                if (whites === grays && (!clueN || whites === clueN)) emit();
                if (!aborted && solutions.length < limit && !(clueN && region.length >= clueN * 2)) {
                    const next = list.slice();
                    const added = [];
                    for (const v of neighbors[u]) {
                        if (assigned[v] < 0 && !seen[v]) { seen[v] = 1; added.push(v); next.push(v); }
                    }
                    grow(next);
                    for (const v of added) seen[v] = 0;
                }
                whites = savedWhites;
                grays = savedGrays;
                clueN = prevClue;
                assigned[u] = -1;
                region.pop();
            }
        };

        // 1マスだけの領域は、白と灰色が同数にならないので、必ず広げる
        const first = [];
        for (const v of neighbors[anchor]) if (assigned[v] < 0) { seen[v] = 1; first.push(v); }
        grow(first);
        assigned[anchor] = -1;
    };
    const start = choose();
    if (start !== -2) search(start);
    const count = aborted && solutions.length < limit ? limit : solutions.length;
    return { count, solutions };
}

// 領域の番号の並び（マスごと）から、領域ごとのマスの並び
export const groupsOf = (ids) => {
    const groups = [];
    ids.forEach((id, cell) => { (groups[id] ??= []).push(cell); });
    return groups.filter(Boolean);
};

// ---------- 作る ----------

// 白黒の釣り合いが取れるよう偶数のマスを、ドミノ（2マス）で敷き詰める（ランダム）。マスごとのドミノの番号
function dominoTiling(width, height, random) {
    const total = width * height;
    const owner = new Int16Array(total).fill(-1);
    let count = 0;
    const place = (cell) => {
        while (cell < total && owner[cell] >= 0) cell++;
        if (cell === total) return true;
        const r = Math.floor(cell / width);
        const c = cell % width;
        const options = [];
        if (c < width - 1 && owner[cell + 1] < 0) options.push(cell + 1);
        if (r < height - 1) options.push(cell + width);
        if (options.length === 2 && random() < 0.5) options.reverse();
        for (const other of options) {
            owner[cell] = count;
            owner[other] = count;
            count++;
            if (place(cell + 1)) return true;
            count--;
            owner[cell] = -1;
            owner[other] = -1;
        }
        return false;
    };
    return place(0) ? owner : null;
}

// ドミノを、となり合うものどうし合わせて、大きさが maxArea 以下の領域にする。領域ごとのマスの並び
export function partition(width, height, maxArea, random) {
    const tiling = dominoTiling(width, height, random);
    if (!tiling) return null;
    const total = width * height;
    let groups = groupsOf(tiling);
    const ownerOf = () => {
        const owner = new Int16Array(total);
        groups.forEach((cells, i) => cells.forEach(cell => { owner[cell] = i; }));
        return owner;
    };
    const rounds = Math.ceil(groups.length * 1.2);
    for (let round = 0; round < rounds; round++) {
        const owner = ownerOf();
        const a = randomInt(random, groups.length);
        if (groups[a].length >= maxArea) continue;
        const near = new Set();
        for (const cell of groups[a]) {
            const r = Math.floor(cell / width);
            const c = cell % width;
            if (r > 0) near.add(owner[cell - width]);
            if (r < height - 1) near.add(owner[cell + width]);
            if (c > 0) near.add(owner[cell - 1]);
            if (c < width - 1) near.add(owner[cell + 1]);
        }
        near.delete(a);
        const options = [...near].filter(b => groups[a].length + groups[b].length <= maxArea);
        if (!options.length) continue;
        const b = options[randomInt(random, options.length)];
        groups = groups.filter((_, i) => i !== a && i !== b).concat([groups[a].concat(groups[b])]);
    }
    return groups;
}

// 領域ごとに、半分のマスを灰色にする。領域の中で、ある1マスから近い順に並べて、前半を白・後半を灰色にする
// （白と灰色がそれぞれかたまりになり、小さく区切れる場所が減って、別解が少なくなる）。マスごとの色
export function paint(width, height, groups, random) {
    const colors = new Array(width * height).fill(WHITE);
    for (const cells of groups) {
        const inGroup = new Set(cells);
        const start = cells[randomInt(random, cells.length)];
        const order = [start];
        const seen = new Set(order);
        for (let i = 0; i < order.length; i++) {
            const cell = order[i];
            const r = Math.floor(cell / width);
            const c = cell % width;
            const around = shuffle([r > 0 ? cell - width : -1, r < height - 1 ? cell + width : -1, c > 0 ? cell - 1 : -1, c < width - 1 ? cell + 1 : -1], random);
            for (const next of around) if (next >= 0 && inGroup.has(next) && !seen.has(next)) { seen.add(next); order.push(next); }
        }
        const polarity = random() < 0.5 ? GRAY : WHITE;
        order.forEach((cell, i) => { colors[cell] = i < cells.length / 2 ? polarity : 1 - polarity; });
    }
    return colors;
}

const keyOf = (cells) => cells.slice().sort((a, b) => a - b).join(',');
const keysOf = (groups) => new Set(groups.map(keyOf));

// 同じシードと難しさなら同じ問題。最初の数字から、別解があるたびに、別解を打ち消せるマスに数字を足して、解を1つにする
// （数字は、そのマスがある領域の白いマスの数。別解で、そのマスのある領域の大きさがちがえば、別解は消える）
export function buildPuzzle(seed, difficulty = 'normal') {
    const level = SIZES[difficulty] ? difficulty : 'normal';
    const [width, height] = SIZES[level];
    const total = width * height;
    const random = createRandom(seed);
    for (let attempt = 0; attempt < 200; attempt++) {
        const groups = partition(width, height, MAX_AREA[level], random);
        if (!groups) continue;
        const colors = paint(width, height, groups, random);
        const answerKeys = keysOf(groups);
        const groupOf = new Int16Array(total);
        groups.forEach((cells, i) => cells.forEach(cell => { groupOf[cell] = i; }));
        const clueCells = new Set();
        const regionClued = new Set();
        const addClue = (cell) => { clueCells.add(cell); regionClued.add(groupOf[cell]); };
        // 最初に付ける数字（やさしいほど多い）
        shuffle(groups.map((_, i) => i), random).slice(0, Math.floor(groups.length * CLUE_RATIO[level])).forEach(i => addClue(groups[i][randomInt(random, groups[i].length)]));
        const build = () => ({ width, height, colors, clues: [...clueCells].sort((a, b) => a - b).map(cell => [cell, groups[groupOf[cell]].length / 2]) });
        for (let step = 0; step <= total; step++) {
            const { count, solutions } = countSolutions(build(), 2, STEP_NODES);
            if (count === 1) return trim(build(), groups, level, random);
            const other = solutions.map(groupsOf).find(list => list.length !== groups.length || list.some(cells => !answerKeys.has(keyOf(cells))));
            // まず、答えの領域の中で白と灰色のマスの色を入れ替えて、別解を打ち消せないか試す（答えは変わらず、数字も増えない）
            if (other) {
                const otherKeys = keysOf(other);
                const differing = groups.filter(cells => !otherKeys.has(keyOf(cells)) && cells.length >= 2);
                let fixed = false;
                for (let tries = 0; tries < 12 && differing.length && !fixed; tries++) {
                    const cells = differing[randomInt(random, differing.length)];
                    const whites = cells.filter(cell => colors[cell] === WHITE);
                    const grays = cells.filter(cell => colors[cell] === GRAY);
                    const a = whites[randomInt(random, whites.length)];
                    const b = grays[randomInt(random, grays.length)];
                    colors[a] = GRAY; colors[b] = WHITE;
                    const valid = other.every(list => {
                        const g = list.filter(cell => colors[cell] === GRAY).length;
                        return g * 2 === list.length && list.every(cell => !clueCells.has(cell) || groups[groupOf[cell]].length === list.length);
                    });
                    if (valid) { colors[a] = WHITE; colors[b] = GRAY; } else fixed = true;
                }
                if (fixed) continue;
            }
            let pool = [];
            if (other) {
                const otherSize = new Int16Array(total);
                other.forEach(cells => cells.forEach(cell => { otherSize[cell] = cells.length; }));
                const killing = [...Array(total).keys()].filter(cell => !clueCells.has(cell) && otherSize[cell] !== groups[groupOf[cell]].length);
                // 数字のまだない領域のマスを先に（数字が各領域に行き渡る）
                pool = killing.filter(cell => !regionClued.has(groupOf[cell]));
                if (!pool.length) pool = killing;
            }
            if (!pool.length) pool = [...Array(total).keys()].filter(cell => !clueCells.has(cell));
            if (!pool.length) break;
            addClue(pool[randomInt(random, pool.length)]);
        }
    }
    throw new Error('ダブルチョコの問題を作れませんでした');
}

// 解が1つのまま、数字を減らす（やさしいほど多く残す）。数字を1つずつ外してみて、解が1つのままなら外す
function trim(puzzle, groups, level, random) {
    const keep = Math.ceil(groups.length * CLUE_RATIO[level]);
    let clues = puzzle.clues;
    for (const clue of shuffle(clues.slice(), random)) {
        if (clues.length <= keep) break;
        const next = clues.filter(x => x !== clue);
        if (countSolutions({ ...puzzle, clues: next }, 2, TRIM_NODES).count === 1) clues = next;
    }
    return { ...puzzle, clues };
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
