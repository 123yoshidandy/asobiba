// games/numberlink からコピーしたファイル。ここでは直さず、games/numberlink で直してから同期する
/**
 * ナンバーリンクのロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：同じ数字どうしを、たて・よこの線でつなぐ。線は交わらず、枝分かれせず、すべてのマスを通る
 * 問題：{ width, height, ends: [[マス, マス]…] }（ends[p] が数字 p+1 の2つのマス。マスは左上から行ごとの番号）
 * 状態：{ paths: [[マス…]…] }（paths[p] は数字 p+1 の線。片方の数字のマスから始まる。引いていなければ []）
 * 入力：{ type: 'path', pair, cells }（数字 pair+1 の線を cells に引き直す。重なったほかの線は、そこで切れる）
 *       { type: 'clear', pair }（数字 pair+1 の線を消す）
 *
 * 盤の種類「橋」（シードで決まる。variantSeed）：問題に bridges: [マス…]。橋のマスは、たての線とよこの線が1本ずつ、まっすぐ通って交差する（同じ線は2回通れない）
 * 解くときは、橋のマスを「よこの点（番号はマスのまま）」と「たての点（width*height+何番目の橋か）」の2つに分けたつながり（graphOf）で考える
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const SIZES = { easy: 5, normal: 7, hard: 9 };
// 数字の組の数の目安（多いほど線が短く、解が1つに決まりやすい）
const PAIR_RANGE = { easy: [4, 5], normal: [6, 8], hard: [8, 11] };

// ---------- 盤面の道具 ----------

const neighborCache = new Map();
export function neighborsOf(width, height) {
    const key = `${width}x${height}`;
    if (!neighborCache.has(key)) {
        const list = [];
        for (let i = 0; i < width * height; i++) {
            const r = Math.floor(i / width);
            const c = i % width;
            const n = [];
            if (r > 0) n.push(i - width);
            if (c < width - 1) n.push(i + 1);
            if (r < height - 1) n.push(i + width);
            if (c > 0) n.push(i - 1);
            list.push(n);
        }
        neighborCache.set(key, list);
    }
    return neighborCache.get(key);
}

export const isAdjacent = (width, a, b) => (Math.abs(a - b) === width) || (Math.abs(a - b) === 1 && Math.floor(a / width) === Math.floor(b / width));

// 解くときのつながり。橋がなければマスそのまま。橋のマスは、よこの点とたての点に分ける
export function graphOf(puzzle) {
    const { width, height, bridges } = puzzle;
    const size = width * height;
    const grid = neighborsOf(width, height);
    if (!bridges?.length) return { size, nodes: size, nbrs: grid, cellOf: (node) => node };
    const at = new Map(bridges.map((cell, k) => [cell, size + k]));
    const nbrs = grid.map((list, i) => (at.has(i)
        ? list.filter(n => Math.abs(n - i) === 1)
        : list.map(n => (at.has(n) && Math.abs(n - i) === width ? at.get(n) : n))));
    bridges.forEach(cell => nbrs.push([cell - width, cell + width]));
    return { size, nodes: size + bridges.length, nbrs, cellOf: (node) => (node < size ? node : bridges[node - size]) };
}

// 線（マスの並び）を、点の並びにする。橋のマスは、前のマスから来た向きで、たて・よこを分ける
export function toNodes(puzzle, path) {
    const { width, height, bridges } = puzzle;
    if (!bridges?.length) return path;
    return path.map((cell, i) => {
        const k = bridges.indexOf(cell);
        return k >= 0 && i > 0 && Math.abs(cell - path[i - 1]) === width ? width * height + k : cell;
    });
}

// 線の先の last から cell へ進むと、橋の上で曲がることになるか
export const turnsOnBridge = (puzzle, cells, cell) => {
    if (!puzzle.bridges?.length || cells.length < 2) return false;
    const last = cells[cells.length - 1];
    return puzzle.bridges.includes(last) && cell - last !== last - cells[cells.length - 2];
};

// マスごとの数字（-1 なし、それ以外は組の番号）
export function endGrid(puzzle) {
    const grid = new Int8Array(puzzle.width * puzzle.height).fill(-1);
    puzzle.ends.forEach(([a, b], p) => { grid[a] = p; grid[b] = p; });
    return grid;
}

// 数字 pair の線を path にする。重なるほかの線は、重なる手前で切る（数字1つだけになったら消す）
export function layPath(paths, pair, path, puzzle = {}) {
    const taken = new Set(toNodes(puzzle, path));
    return paths.map((other, p) => {
        if (p === pair) return path;
        const cut = toNodes(puzzle, other).findIndex(node => taken.has(node));
        if (cut < 0) return other;
        return cut >= 2 ? other.slice(0, cut) : [];
    });
}

// ---------- 理屈で決まる手 ----------

// 引いてある線（正しいとする）から、行き先が足りない分しかないマスを1つ返す（なければ null）。数字のマスは線が1本、ほかのマスは2本
// つなげないのは、埋まったマス・違う数字につながる線どうし・同じ線の中（輪になる）。今の画面で引ける手（数字か線の先から出る手）だけを返す
// 返り値：{ cell, others: [つなぐ先のマス], kind: 'number' | 'tip' | 'empty' }
export function forcedMove(puzzle, paths) {
    const { nodes: size, nbrs, cellOf } = graphOf(puzzle);
    const owners = new Int8Array(size).fill(-1);
    owners.set(endGrid(puzzle));
    const degree = new Int8Array(size);
    const color = Int8Array.from(owners);
    const line = new Int8Array(size).fill(-1);
    const drawable = new Set(); // そこから指で引き始められるマス（線の先と、まだ線のない組の数字）
    paths.forEach((cells, pair) => {
        const path = toNodes(puzzle, cells);
        if (!path.length) {
            puzzle.ends[pair].forEach(cell => drawable.add(cell));
            return;
        }
        path.forEach((cell, i) => {
            color[cell] = pair;
            line[cell] = pair;
            degree[cell] = (i > 0) + (i < path.length - 1);
        });
        const tip = path[path.length - 1];
        if (owners[tip] < 0) drawable.add(tip);
    });
    const open = (cell) => degree[cell] < (owners[cell] >= 0 ? 1 : 2);
    const joinable = (a, b) => open(b)
        && (line[a] < 0 || line[a] !== line[b])
        && (color[a] < 0 || color[b] < 0 || color[a] === color[b]);
    // 線の先と数字を先に見る（そのまま引き始められるので、分かりやすい）
    const cells = Array.from({ length: size }, (_, i) => i).sort((a, b) => drawable.has(b) - drawable.has(a) || a - b);
    for (const cell of cells) {
        if (!open(cell)) continue;
        const need = (owners[cell] >= 0 ? 1 : 2) - degree[cell];
        const others = nbrs[cell].filter(n => joinable(cell, n));
        if (others.length !== need || !(drawable.has(cell) || others.some(n => drawable.has(n)))) continue;
        return { cell: cellOf(cell), others: others.map(cellOf), kind: owners[cell] >= 0 ? 'number' : degree[cell] ? 'tip' : 'empty' };
    }
    return null;
}

// ---------- 解く（解の数を limit まで数える） ----------

export function countSolutions(puzzle, limit = 2, { maxNodes = 2_000_000, keep = false } = {}) {
    const { ends } = puzzle;
    const { nodes: size, nbrs, cellOf } = graphOf(puzzle);
    const color = new Int8Array(size).fill(-1);
    const head = ends.map(([a]) => a);
    const target = ends.map(([, b]) => b);
    const done = ends.map(() => false);
    const trail = ends.map(([a]) => [a]);
    ends.forEach(([a, b], p) => { color[a] = p; color[b] = p; });
    let count = 0;
    let first = null;
    const solutions = [];
    let nodes = 0;

    // 開いた口（伸ばしている先・まだつながっていない相手の数字）か
    const isOpenEnd = (cell) => {
        const p = color[cell];
        return p >= 0 && !done[p] && (head[p] === cell || target[p] === cell);
    };

    // 空いたマスが、2本の線を受けられるか（空いたマスか開いた口が2つ以上となりにある）
    const cellAlive = (cell) => {
        let free = 0;
        for (const n of nbrs[cell]) if (color[n] < 0 || isOpenEnd(n)) free++;
        return free >= 2;
    };

    // 空いたマスの島ごとに、つなげる組があるか・組の両端が同じ島に面しているか
    const region = new Int16Array(size);
    const regionsOk = () => {
        region.fill(-1);
        let regions = 0;
        const stack = [];
        for (let s = 0; s < size; s++) {
            if (color[s] >= 0 || region[s] >= 0) continue;
            region[s] = regions;
            stack.push(s);
            while (stack.length) {
                const cell = stack.pop();
                for (const n of nbrs[cell]) {
                    if (color[n] < 0 && region[n] < 0) {
                        region[n] = regions;
                        stack.push(n);
                    }
                }
            }
            regions++;
        }
        const served = new Uint8Array(regions);
        for (let p = 0; p < ends.length; p++) {
            if (done[p]) continue;
            const h = head[p];
            const t = target[p];
            if (nbrs[h].includes(t)) {
                // となりどうしなら、そのままつなげる。島に寄り道もできる
                for (const n of nbrs[h]) if (color[n] < 0) for (const m of nbrs[t]) if (color[m] < 0 && region[m] === region[n]) served[region[n]] = 1;
                continue;
            }
            let met = false;
            for (const n of nbrs[h]) {
                if (color[n] >= 0) continue;
                for (const m of nbrs[t]) {
                    if (color[m] >= 0 || region[m] !== region[n]) continue;
                    served[region[n]] = 1;
                    met = true;
                }
            }
            if (!met) return false;
        }
        for (let r = 0; r < regions; r++) if (!served[r]) return false;
        return true;
    };

    const search = () => {
        if (count >= limit || ++nodes > maxNodes) return;
        // いちばん選び方の少ない口から伸ばす
        let best = -1;
        let bestOptions = null;
        for (let p = 0; p < ends.length; p++) {
            if (done[p]) continue;
            const options = nbrs[head[p]].filter(n => color[n] < 0 || n === target[p]);
            if (!options.length) return;
            if (!bestOptions || options.length < bestOptions.length) {
                best = p;
                bestOptions = options;
                if (options.length === 1) break;
            }
        }
        if (best < 0) {
            if (color.includes(-1)) return;
            count++;
            if (!first) first = trail.map(path => path.slice());
            if (keep) solutions.push(trail.map(path => path.slice()));
            return;
        }
        const p = best;
        const from = head[p];
        for (const next of bestOptions) {
            if (next === target[p]) {
                done[p] = true;
                trail[p].push(next);
                if (regionsOk() && nbrs[from].every(n => color[n] >= 0 || cellAlive(n))) search();
                trail[p].pop();
                done[p] = false;
            } else {
                color[next] = p;
                head[p] = next;
                trail[p].push(next);
                const touched = [...nbrs[from], ...nbrs[next]];
                if (touched.every(n => color[n] >= 0 || cellAlive(n)) && regionsOk()) search();
                trail[p].pop();
                head[p] = from;
                color[next] = -1;
            }
            if (count >= limit) return;
        }
    };

    search();
    const cellsOfPaths = (paths) => paths.map(path => path.map(cellOf));
    return { count, paths: first && cellsOfPaths(first), solutions: solutions.map(cellsOfPaths), complete: nodes <= maxNodes };
}

// ---------- 生成 ----------

// 盤面を道で敷き詰める：1マスずつの道から始め、となりあう道の端どうしをつないでいく
// 道が自分自身に触れる（つながっていないマスどうしがとなりあう）つなぎ方はしない（遠回りの別解ができやすいため）
// 橋は、先に「左・橋・右」と「上・橋・下」の道にしておく（橋が線の端にならない）。1本の道が、同じ橋を2回通るつなぎ方はしない
function randomCover(puzzle, random, pairTarget) {
    const { width, height, bridges = [] } = puzzle;
    const { nodes: size, nbrs, cellOf } = graphOf(puzzle);
    let paths = Array.from({ length: size }, (_, i) => [i]);
    const owner = Array.from({ length: size }, (_, i) => i);
    bridges.forEach((cell, k) => {
        for (const seg of [[cell - 1, cell, cell + 1], [cell - width, width * height + k, cell + width]]) {
            paths[seg[0]] = seg;
            for (const node of seg.slice(1)) {
                paths[node] = null;
                owner[node] = seg[0];
            }
        }
    });
    const twice = (a, b) => bridges.length > 0 && new Set([...a, ...b].map(cellOf)).size < a.length + b.length;
    const maxLen = Math.max(4, Math.round(size / pairTarget * 1.8));

    const touchesSelf = (a, b, link) => {
        const set = new Set(b);
        for (const cell of a) {
            for (const n of nbrs[cell]) {
                if (!set.has(n)) continue;
                if (cell === link[0] && n === link[1]) continue;
                return true;
            }
        }
        return false;
    };

    while (paths.filter(Boolean).length > pairTarget) {
        const candidates = [];
        paths.forEach((path, id) => {
            if (!path) return;
            for (const end of new Set([path[0], path[path.length - 1]])) {
                for (const n of nbrs[end]) {
                    const other = owner[n];
                    if (other === id) continue;
                    const q = paths[other];
                    if (q[0] !== n && q[q.length - 1] !== n) continue;
                    if (path.length + q.length > maxLen || twice(path, q)) continue;
                    if (id < other) candidates.push([id, end, other, n]);
                }
            }
        });
        if (!candidates.length) break;
        // 短い道どうしを先につなぐ（1マスの道を残さない）
        candidates.sort((x, y) => (paths[x[0]].length + paths[x[2]].length) - (paths[y[0]].length + paths[y[2]].length));
        const pool = candidates.slice(0, Math.max(1, Math.ceil(candidates.length / 3)));
        shuffle(pool, random);
        // 自分に触れないつなぎ方を先に探し、なければ（行き詰まったら）触れるつなぎ方も使う
        const choice = pool.find(([id, end, other, n]) => !touchesSelf(paths[id], paths[other], [end, n]))
            ?? candidates.find(([id, end, other, n]) => !touchesSelf(paths[id], paths[other], [end, n]))
            ?? pool[0];
        const [id, end, other, n] = choice;
        const a = paths[id];
        const b = paths[other];
        const left = a[0] === end ? a.slice().reverse() : a;
        const right = b[0] === n ? b : b.slice().reverse();
        const joined = [...left, ...right];
        paths[id] = joined;
        paths[other] = null;
        joined.forEach(cell => { owner[cell] = id; });
    }
    return paths.filter(Boolean);
}

// 別解があれば、元の答えと別解で通る線が違うマスで、元の道を2つに切る（数字の組が1つ増える）
function splitAtDifference(paths, other, ofBridge) {
    // 別解で、となりあうマスどうしの線（つながり）を集める
    const links = new Set();
    other.forEach(path => path.forEach((cell, i) => { if (i) links.add(Math.min(cell, path[i - 1]) + ':' + Math.max(cell, path[i - 1])); }));
    // 元の答えで、別解にないつながりのうち、切っても両側が3マス以上残るところ
    const cuts = [];
    paths.forEach((path, p) => {
        for (let i = 3; i <= path.length - 3; i++) {
            const a = path[i - 1];
            const b = path[i];
            if (!links.has(Math.min(a, b) + ':' + Math.max(a, b)) && !ofBridge(a) && !ofBridge(b)) cuts.push([p, i]);
        }
    });
    if (!cuts.length) return null;
    // 真ん中に近い切り方を選ぶ（短い道ばかりにしない）
    cuts.sort((x, y) => Math.abs(x[1] - paths[x[0]].length / 2) - Math.abs(y[1] - paths[y[0]].length / 2));
    const [p, i] = cuts[0];
    return [...paths.slice(0, p), paths[p].slice(0, i), paths[p].slice(i), ...paths.slice(p + 1)];
}

const toPuzzle = (base, paths) => {
    const { cellOf } = graphOf(base);
    return {
        width: base.width,
        height: base.height,
        // 数字の番号は左上から順に付ける
        ends: paths.map(path => [cellOf(path[0]), cellOf(path[path.length - 1])].sort((a, b) => a - b)).sort((x, y) => x[0] - y[0]),
        ...(base.bridges ? { bridges: base.bridges } : {})
    };
};

// 盤の種類はシードの置き場で分ける。ふだんの乱数のシード（2^32 未満）はふつうの盤
const BRIDGE_BASE = 2 ** 40;
export const variantSeed = (variant, seed) => (variant === 'bridge' ? BRIDGE_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= BRIDGE_BASE ? 'bridge' : 'standard');

export const BRIDGE_COUNT = { easy: 1, normal: 2, hard: 3 };

// 橋の場所：端でないマスから、たがいに3マス以上離して選ぶ（隣の道が重ならない）
function placeBridges(size, count, random) {
    const inner = [];
    for (let r = 1; r < size - 1; r++) for (let c = 1; c < size - 1; c++) inner.push(r * size + c);
    const chosen = [];
    for (const cell of shuffle(inner, random)) {
        const far = chosen.every(o => Math.abs(Math.floor(o / size) - Math.floor(cell / size)) + Math.abs((o % size) - (cell % size)) >= 3);
        if (far) chosen.push(cell);
        if (chosen.length === count) break;
    }
    return chosen.sort((a, b) => a - b);
}

// 同じシードと難しさからは、同じ問題になる
export function generate(seed, difficulty = 'normal') {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const [low, high] = PAIR_RANGE[difficulty] ?? PAIR_RANGE.normal;
    const bridged = variantOfSeed(seed) === 'bridge';
    const random = createRandom(seed);
    for (let attempt = 0; attempt < 500; attempt++) {
        const pairTarget = low + randomInt(random, high - low + 1);
        const base = { width: size, height: size };
        if (bridged) base.bridges = placeBridges(size, BRIDGE_COUNT[difficulty] ?? BRIDGE_COUNT.normal, random);
        const area = size * size;
        const ofBridge = (node) => bridged && (node >= area || base.bridges.includes(node));
        let paths = randomCover(base, random, pairTarget);
        if (paths.some(path => path.length < 3 || ofBridge(path[0]) || ofBridge(path[path.length - 1]))) continue;
        while (paths && paths.length <= high + 2) {
            const puzzle = toPuzzle(base, paths);
            const { count, complete, solutions } = countSolutions(puzzle, 2, { maxNodes: 100_000, keep: true });
            if (!complete) break;
            if (count === 1) return puzzle;
            if (count < 2) break;
            const { cellOf } = graphOf(puzzle);
            const cellPaths = paths.map(path => path.map(cellOf));
            const other = solutions.find(sol => !samePaths(sol, cellPaths)) ?? solutions[1];
            paths = splitAtDifference(paths, other.map(path => toNodes(puzzle, path)), ofBridge);
        }
    }
    throw new Error('ナンバーリンクの問題を作れませんでした');
}

// 2つの答えが同じ線か（向きは問わない）
function samePaths(a, b) {
    const key = (list) => list.map(path => { const e = [path[0], path[path.length - 1]].sort((x, y) => x - y); return e.join(',') + ':' + [...path].sort((x, y) => x - y).join(','); }).sort().join('|');
    return key(a) === key(b);
}
