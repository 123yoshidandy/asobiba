/**
 * ギャラクシー（天体ショー）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：盤面を、マスの間の線で、いくつかの領域に分ける。どの領域にも白丸（星）がちょうど1つ入り、
 *         領域は、その白丸を中心に180度回すと、自分にぴったり重なる（点対称）。すべてのマスがどれかの領域に入る
 *         白丸は、マスの中心・マスとマスの間の辺の真ん中・マスの角の点のどれかに置く
 * 問題：{ width, height, dots: [[X, Y]…] }
 *       白丸の位置は、マスの大きさを2とした座標（左上の角が 0, 0。X は 1〜2*width-1、Y は 1〜2*height-1）。並びは Y, X の順
 *         X, Y がどちらも奇数 … マスの中心（マス (X-1)/2 列・(Y-1)/2 行）
 *         どちらか一方だけ偶数 … 辺の真ん中（そこで接する2マスの間）
 *         どちらも偶数 … 角の点（そこに集まる4マスの真ん中）
 *       白丸の個数は 30 まで
 * 状態：{ edges: [辺の番号…] }（引いた境界線。小さい順）
 *       辺は、マスとマスの間の線。盤面の外のふちは含まない
 *         上下に並ぶマスの間（横線）：(行 r と r+1 の間, 列 c) → r * width + c            （r は 0〜height-2）
 *         左右に並ぶマスの間（縦線）：(行 r, 列 c と c+1 の間) → (height-1) * width + r * (width-1) + c （c は 0〜width-2）
 * 入力：{ edges: [辺の番号…], value: 1 | 0 }（1 でその辺に線を引き、0 で消す）
 *
 * 白丸 (X, Y) を中心に180度回すと、マス（列 c, 行 r）は、マス（列 X-1-c, 行 Y-1-r）に移る
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const SIZES = { easy: 5, normal: 7, hard: 9 };
// 白丸の個数の上限（これを超える問題は作らない）と、1つの領域の大きさ（マスの数）の上限
const MAX_DOTS = { easy: 9, normal: 15, hard: 24 };
const MAX_AREA = { easy: 7, normal: 10, hard: 13 };
// はじめに置く白丸の数
const SEEDS = { easy: 3, normal: 5, hard: 7 };
// 問題の候補を何個作って、その中から選ぶか
const CANDIDATES = 12;
export const MAX_DOT_COUNT = 30;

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

// ---------- 白丸 ----------

// 白丸が接しているマス（中心なら1つ・辺の真ん中なら2つ・角の点なら4つ）
export function dotCells(puzzle, [X, Y]) {
    const { width: w } = puzzle;
    const cols = X % 2 ? [(X - 1) / 2] : [X / 2 - 1, X / 2];
    const rows = Y % 2 ? [(Y - 1) / 2] : [Y / 2 - 1, Y / 2];
    const cells = [];
    for (const r of rows) for (const c of cols) cells.push(r * w + c);
    return cells;
}

// 白丸を中心に180度回したときの、マスの行き先（盤面の外なら -1）
export function mirrorCell(puzzle, [X, Y], cell) {
    const { width: w, height: h } = puzzle;
    const c = X - 1 - (cell % w);
    const r = Y - 1 - Math.floor(cell / w);
    return c >= 0 && c < w && r >= 0 && r < h ? r * w + c : -1;
}

export const isDot = (puzzle, dot) => Array.isArray(dot) && dot.length === 2 && Number.isInteger(dot[0]) && Number.isInteger(dot[1])
    && dot[0] >= 1 && dot[0] <= 2 * puzzle.width - 1 && dot[1] >= 1 && dot[1] <= 2 * puzzle.height - 1;

// ---------- 領域 ----------

// 引いた線で区切られた領域。{ cells } の並びと、マスごとの領域の番号
export function regionsOf(puzzle, edges) {
    const { width: w, height: h } = puzzle;
    const drawn = new Set(edges);
    const nh = horizontalCount(puzzle);
    const owner = new Int16Array(w * h).fill(-1);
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
        regions.push({ cells });
    }
    return { regions, owner };
}

// 領域の状況。regions の各要素に、次を足す
//   touching  領域のマスに接している白丸の番号
//   inside    その白丸が、全部この領域の中にあるもの
//   symmetric inside がちょうど1つで、その白丸を中心に回すと自分に重なるか
// 切られた白丸（接しているマスが、複数の領域に分かれている）の番号は split に入れる
export function analyze(puzzle, edges) {
    const { regions, owner } = regionsOf(puzzle, edges);
    const split = [];
    regions.forEach(region => { region.touching = []; region.inside = []; region.symmetric = false; });
    puzzle.dots.forEach((dot, d) => {
        const ids = new Set(dotCells(puzzle, dot).map(cell => owner[cell]));
        ids.forEach(id => regions[id].touching.push(d));
        if (ids.size > 1) split.push(d);
        else regions[[...ids][0]].inside.push(d);
    });
    regions.forEach((region, id) => {
        if (region.inside.length !== 1) return;
        const dot = puzzle.dots[region.inside[0]];
        region.symmetric = region.cells.every(cell => {
            const m = mirrorCell(puzzle, dot, cell);
            return m >= 0 && owner[m] === id;
        });
    });
    return { regions, owner, split };
}

// 領域がそれだけで正しい（白丸がちょうど1つ全部入り、その白丸を中心に点対称）
export const regionOk = (region) => region.touching.length === 1 && region.inside.length === 1 && region.symmetric;

// ---------- 解く ----------

const popcount = (x) => { let n = 0; for (; x; x &= x - 1) n++; return n; };
const lowBit = (x) => 31 - Math.clz32(x & -x);

// 解を limit 個まで数える。owners は見つけた解（マスごとの白丸の番号の並び）
// 方法：マスごとに「どの白丸の領域に入りうるか」を持ち、点対称の相手・つながり（白丸のマスから届くか）で絞り込みながら、候補の少ないマスから決める
export function countSolutions(puzzle, limit = 2, nodeLimit = 200000) {
    const { width: w, height: h, dots } = puzzle;
    const n = w * h;
    const nd = dots.length;
    if (nd === 0 || nd > MAX_DOT_COUNT) return { count: 0, owners: [] };
    const mirror = dots.map(dot => Int16Array.from({ length: n }, (_, cell) => mirrorCell(puzzle, dot, cell)));
    const cores = dots.map(dot => dotCells(puzzle, dot));
    const start = new Int32Array(n);
    for (let x = 0; x < n; x++) for (let d = 0; d < nd; d++) if (mirror[d][x] >= 0) start[x] |= 1 << d;
    // 白丸のマスは、その白丸のもの（2つの白丸が同じマスに接していれば、解はない）
    const fixed = new Set();
    for (let d = 0; d < nd; d++) {
        for (const cell of cores[d]) {
            if (fixed.has(cell) || !(start[cell] & (1 << d))) return { count: 0, owners: [] };
            fixed.add(cell);
            start[cell] = 1 << d;
        }
    }
    const neighbors = Array.from({ length: n }, (_, cell) => {
        const r = Math.floor(cell / w);
        const c = cell % w;
        const list = [];
        if (r > 0) list.push(cell - w);
        if (r < h - 1) list.push(cell + w);
        if (c > 0) list.push(cell - 1);
        if (c < w - 1) list.push(cell + 1);
        return list;
    });

    // 絞り込み。矛盾したら false
    const propagate = (dom) => {
        let changed = true;
        const queue = new Int16Array(n);
        const seen = new Uint8Array(n);
        while (changed) {
            changed = false;
            for (let x = 0; x < n; x++) {
                let bits = dom[x];
                if (!bits) return false;
                // 点対称の相手のマスも、その白丸に入れなければ、この白丸は外す
                for (let rest = bits; rest; rest &= rest - 1) {
                    const d = lowBit(rest);
                    const m = mirror[d][x];
                    if (m < 0 || !(dom[m] & (1 << d))) bits &= ~(1 << d);
                }
                if (!bits) return false;
                if (bits !== dom[x]) { dom[x] = bits; changed = true; }
                // 白丸が1つに決まったマスは、点対称の相手も同じ白丸に決まる
                if ((bits & (bits - 1)) === 0) {
                    const d = lowBit(bits);
                    const m = mirror[d][x];
                    if (dom[m] !== bits) {
                        if (!(dom[m] & bits)) return false;
                        dom[m] = bits;
                        changed = true;
                    }
                }
            }
            // つながり：白丸のマスから、その白丸に入れるマスだけをたどって届かないマスは、その白丸のものにならない
            for (let d = 0; d < nd; d++) {
                const bit = 1 << d;
                seen.fill(0);
                let head = 0;
                let tail = 0;
                for (const cell of cores[d]) { seen[cell] = 1; queue[tail++] = cell; }
                while (head < tail) {
                    const cell = queue[head++];
                    for (const next of neighbors[cell]) {
                        if (!seen[next] && (dom[next] & bit)) { seen[next] = 1; queue[tail++] = next; }
                    }
                }
                for (let x = 0; x < n; x++) {
                    if ((dom[x] & bit) && !seen[x]) {
                        dom[x] &= ~bit;
                        if (!dom[x]) return false;
                        changed = true;
                    }
                }
            }
        }
        return true;
    };

    const owners = [];
    let nodes = 0;
    let aborted = false;
    const search = (dom) => {
        if (owners.length >= limit) return;
        if (nodes++ > nodeLimit) { aborted = true; return; }
        if (!propagate(dom)) return;
        let pick = -1;
        let best = 99;
        for (let x = 0; x < n; x++) {
            const c = popcount(dom[x]);
            if (c > 1 && c < best) { best = c; pick = x; if (c === 2) break; }
        }
        if (pick < 0) {
            owners.push(Array.from(dom, bits => lowBit(bits)));
            return;
        }
        for (let rest = dom[pick]; rest; rest &= rest - 1) {
            const next = Int32Array.from(dom);
            next[pick] = rest & -rest;
            search(next);
            if (owners.length >= limit || aborted) return;
        }
    };
    search(start);
    // 探しきれなかったら、解が1つとは言えないので limit 個とみなす
    const count = aborted && owners.length < limit ? limit : owners.length;
    return { count, owners };
}

// マスごとの白丸の番号から、引くべき線（小さい順）
export function edgesOfOwners(puzzle, owners) {
    const edges = [];
    for (let e = 0; e < edgeCount(puzzle); e++) {
        const [a, b] = edgeCells(puzzle, e);
        if (owners[a] !== owners[b]) edges.push(e);
    }
    return edges;
}

// ---------- ヒントだけで使う調べ方 ----------
// 問題の作り方（countSolutions）には使わない。引いた線は、すべて正しいものとして使う
// dom はマスごとの、入りうる白丸のビット

// 調べる道具。level 0 は白丸に接するマスだけ、1 は点対称と引いた線、2 はさらに白丸とのつながりまで使う
export function hintSolver(puzzle, drawnEdges) {
    const { width: w, height: h, dots } = puzzle;
    const n = w * h;
    const mirror = dots.map(dot => Int16Array.from({ length: n }, (_, cell) => mirrorCell(puzzle, dot, cell)));
    const cores = dots.map(dot => dotCells(puzzle, dot));
    const drawn = new Set(drawnEdges);
    const nh = horizontalCount(puzzle);
    // 線で区切られていない、となりのマス
    const open = Array.from({ length: n }, (_, cell) => {
        const r = Math.floor(cell / w);
        const c = cell % w;
        const list = [];
        if (r > 0 && !drawn.has((r - 1) * w + c)) list.push(cell - w);
        if (r < h - 1 && !drawn.has(r * w + c)) list.push(cell + w);
        if (c > 0 && !drawn.has(nh + r * (w - 1) + c - 1)) list.push(cell - 1);
        if (c < w - 1 && !drawn.has(nh + r * (w - 1) + c)) list.push(cell + 1);
        return list;
    });
    const start = () => {
        const dom = new Int32Array(n);
        for (let x = 0; x < n; x++) for (let d = 0; d < dots.length; d++) if (mirror[d][x] >= 0) dom[x] |= 1 << d;
        cores.forEach((cells, d) => cells.forEach(cell => { dom[cell] = 1 << d; }));
        return dom;
    };
    const single = (bits) => (bits & (bits - 1)) === 0;
    // 絞り込めるだけ絞り込む。行き詰まるなら、そのわけ（文）を返す
    const narrow = (dom, level) => {
        const seen = new Uint8Array(n);
        const queue = new Int16Array(n);
        for (let changed = level > 0; changed;) {
            changed = false;
            for (let x = 0; x < n; x++) {
                let bits = dom[x];
                for (let rest = bits; rest; rest &= rest - 1) {
                    const d = lowBit(rest);
                    const m = mirror[d][x];
                    if (m < 0 || !(dom[m] & (1 << d))) bits &= ~(1 << d);
                }
                if (!bits) return '点対称の相手がないマスができます';
                if (bits !== dom[x]) { dom[x] = bits; changed = true; }
                if (single(bits)) {
                    const m = mirror[lowBit(bits)][x];
                    if (dom[m] !== bits) { dom[m] = bits; changed = true; }
                }
            }
            for (const edge of drawn) {
                const [a, b] = edgeCells(puzzle, edge);
                for (const [from, to] of [[a, b], [b, a]]) {
                    if (!single(dom[from]) || !(dom[to] & dom[from])) continue;
                    dom[to] &= ~dom[from];
                    if (!dom[to]) return 'どの星にも入れないマスができます';
                    changed = true;
                }
            }
            if (level < 2) continue;
            for (let d = 0; d < dots.length; d++) {
                const bit = 1 << d;
                seen.fill(0);
                let tail = 0;
                for (const cell of cores[d]) { seen[cell] = 1; queue[tail++] = cell; }
                for (let head = 0; head < tail; head++) {
                    for (const next of open[queue[head]]) if (!seen[next] && (dom[next] & bit)) { seen[next] = 1; queue[tail++] = next; }
                }
                for (let x = 0; x < n; x++) {
                    if (!(dom[x] & bit) || seen[x]) continue;
                    dom[x] &= ~bit;
                    if (!dom[x]) return 'どの星ともつながれないマスができます';
                    changed = true;
                }
            }
        }
        return null;
    };
    // 1マスを1つの星に仮に決めると行き詰まるものを探して、dom から消す。{ cell, dot, reason }。なければ null
    const trial = (dom) => {
        const cells = Array.from({ length: n }, (_, x) => x).filter(x => !single(dom[x]));
        cells.sort((a, b) => popcount(dom[a]) - popcount(dom[b]));
        for (const cell of cells) {
            for (let rest = dom[cell]; rest; rest &= rest - 1) {
                const d = lowBit(rest);
                const copy = dom.slice();
                copy[cell] = 1 << d;
                const reason = narrow(copy, 2);
                if (!reason) continue;
                dom[cell] &= ~(1 << d);
                return { cell, dot: d, reason };
            }
        }
        return null;
    };
    return { start, narrow, trial };
}

// ---------- 作る ----------

const neighborsOf = (width, height, cell) => {
    const r = Math.floor(cell / width);
    const c = cell % width;
    const list = [];
    if (r > 0) list.push(cell - width);
    if (r < height - 1) list.push(cell + width);
    if (c > 0) list.push(cell - 1);
    if (c < width - 1) list.push(cell + 1);
    return list;
};

// 盤面を、点対称の領域に分ける。{ owner（マスごとの領域の番号）, dots（領域の中心。領域と同じ並び）}
function partition(size, level, random) {
    const w = size;
    const h = size;
    const owner = new Int16Array(w * h).fill(-1);
    const dots = [];
    const areas = [];
    const puzzle = { width: w, height: h };

    // まだ空いているマスに、白丸（領域のはじめ）を置く。中心・辺の真ん中・角の点を、その場で選べるものから選ぶ
    const seed = (cell) => {
        const r = Math.floor(cell / w);
        const c = cell % w;
        const options = [[2 * c + 1, 2 * r + 1], [2 * c + 1, 2 * r + 1]];
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nc = c + dc;
            const nr = r + dr;
            if (nc >= 0 && nc < w && nr >= 0 && nr < h && owner[nr * w + nc] < 0) options.push([2 * c + 1 + dc, 2 * r + 1 + dr]);
        }
        for (const [dc, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
            const cells = [[c + dc, r], [c, r + dr], [c + dc, r + dr]];
            if (cells.every(([x, y]) => x >= 0 && x < w && y >= 0 && y < h && owner[y * w + x] < 0)) options.push([2 * c + 1 + dc, 2 * r + 1 + dr]);
        }
        const dot = options[randomInt(random, options.length)];
        const id = dots.length;
        dots.push(dot);
        areas.push(0);
        for (const x of dotCells(puzzle, dot)) { owner[x] = id; areas[id]++; }
    };

    // 領域を、点対称を保ったまま、1回ぶん広げる（広げられたら true）
    const growOne = (id) => {
        if (areas[id] >= MAX_AREA[level]) return false;
        const options = [];
        for (let y = 0; y < w * h; y++) {
            if (owner[y] !== id) continue;
            for (const x of neighborsOf(w, h, y)) {
                if (owner[x] >= 0) continue;
                const m = mirrorCell(puzzle, dots[id], x);
                if (m >= 0 && m !== x && owner[m] < 0) options.push([x, m]);
            }
        }
        if (!options.length) return false;
        const [x, m] = options[randomInt(random, options.length)];
        owner[x] = id;
        owner[m] = id;
        areas[id] += 2;
        return true;
    };
    const growAll = () => {
        let grown = true;
        while (grown) {
            grown = false;
            const ids = shuffle(dots.map((_, i) => i), random);
            for (const id of ids) if (random() < 0.8 && growOne(id)) grown = true;
            // 確率で飛ばしたせいで止まらないよう、どれも広がらなければ全部を確かめ直す
            if (!grown) for (const id of ids) if (growOne(id)) { grown = true; break; }
        }
    };

    for (let i = 0; i < SEEDS[level]; i++) {
        const free = [];
        owner.forEach((o, cell) => { if (o < 0) free.push(cell); });
        seed(free[randomInt(random, free.length)]);
    }
    growAll();
    for (;;) {
        const free = [];
        owner.forEach((o, cell) => { if (o < 0) free.push(cell); });
        if (!free.length) break;
        seed(free[randomInt(random, free.length)]);
        growAll();
        if (dots.length > MAX_DOTS[level] + 6) return null;
    }
    return { owner, dots };
}

const sortDots = (dots) => dots.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]);

// 同じシードと難しさなら同じ問題。解が1つになるまで、別解とちがうところの領域を、点対称のまま切り離して白丸を増やす
export function generate(seed, difficulty = 'normal') {
    const level = SIZES[difficulty] ? difficulty : 'normal';
    const size = SIZES[level];
    const random = createRandom(seed);
    const base = { width: size, height: size };
    // 作れた問題のうち、白丸がいちばん少ない（領域が大きい）ものを選ぶ
    let best = null;
    let found = 0;
    for (let attempt = 0; attempt < 400 && found < CANDIDATES; attempt++) {
        const made = partition(size, level, random);
        if (!made) continue;
        const { owner, dots } = made;
        for (let fix = 0; fix < 40 && dots.length <= MAX_DOTS[level]; fix++) {
            // 白丸の並びを問題の並び（Y, X の順）にそろえ、解の番号と合わせる
            const order = dots.map((_, i) => i).sort((a, b) => dots[a][1] - dots[b][1] || dots[a][0] - dots[b][0]);
            const rank = new Map(order.map((old, i) => [old, i]));
            const puzzle = { ...base, dots: order.map(i => dots[i]) };
            const { count, owners } = countSolutions(puzzle, 2, 60000);
            if (count === 1) {
                found++;
                if (!best || puzzle.dots.length < best.dots.length) best = puzzle;
                break;
            }
            if (owners.length < 2) break;
            const mine = Array.from(owner, o => rank.get(o));
            const other = owners.find(o => o.some((d, cell) => d !== mine[cell]));
            if (!other) break;
            // ちがうマスのうち、領域の端にあって、切り離しても領域がつながるものを選び、そのマスと点対称の相手を、それぞれ1マスの領域にする
            const differing = shuffle(mine.map((_, cell) => cell).filter(cell => other[cell] !== mine[cell]), random);
            let done = false;
            for (const cell of differing) {
                const id = owner[cell];
                const m = mirrorCell(base, dots[id], cell);
                if (m < 0 || m === cell) continue;
                const members = [];
                owner.forEach((o, x) => { if (o === id && x !== cell && x !== m) members.push(x); });
                const rest = new Set(members);
                const core = dotCells(base, dots[id])[0];
                if (!rest.has(core)) continue;
                // 残りがつながっているか
                const seen = new Set([core]);
                const stack = [core];
                while (stack.length) {
                    const x = stack.pop();
                    for (const y of neighborsOf(size, size, x)) if (rest.has(y) && !seen.has(y)) { seen.add(y); stack.push(y); }
                }
                if (seen.size !== rest.size) continue;
                // 2つが隣り合っているなら辺の真ん中の白丸の1つの領域に、そうでなければ、それぞれ中心の白丸の領域にする
                const [cc, cr] = [cell % size, Math.floor(cell / size)];
                const [mc, mr] = [m % size, Math.floor(m / size)];
                if (Math.abs(cc - mc) + Math.abs(cr - mr) === 1) {
                    dots.push([cc + mc + 1, cr + mr + 1]);
                    owner[cell] = dots.length - 1;
                    owner[m] = dots.length - 1;
                } else {
                    dots.push([2 * cc + 1, 2 * cr + 1]);
                    owner[cell] = dots.length - 1;
                    dots.push([2 * mc + 1, 2 * mr + 1]);
                    owner[m] = dots.length - 1;
                }
                done = true;
                break;
            }
            if (!done) break;
        }
    }
    if (best) return best;
    throw new Error('ギャラクシーの問題を作れませんでした');
}

export { sortDots };
