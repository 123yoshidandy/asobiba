/**
 * ましゅ（Masyu）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：マスの中心を縦横の線で結んで、1つの輪を作る。輪は交わらず、枝分かれしない。丸のあるマスは、必ず通る
 *   白丸：まっすぐ通る。手前か先のマス（どちらか一方か両方）で曲がる
 *   黒丸：そこで曲がる。前後（曲がった先の両方）の隣のマスでは、まっすぐ進む
 *   丸のないマスは、通っても通らなくてもよい
 * 問題：{ width, height, pearls: [0 なし・1 白・2 黒 …] }（マスごと。左上から行ごと）
 * 状態：{ edges: [0|1|2 …] }（辺ごとに 0 未定・1 線・2 ×）
 * 入力：{ edges: [辺の番号…], value: 0|1|2 }（なぞった・押した辺をまとめて同じ値にする）
 *
 * 辺は、となり合うマスの中心を結ぶ。横の辺（上から r 行目の、左から c 番目と c+1 番目の間）が r * (width - 1) + c、
 * その後に縦の辺（上から r 番目と r+1 番目の行の間の、左から c 列目）が height * (width - 1) + r * width + c
 * 方向は 0 上・1 右・2 下・3 左
 *
 * 盤の種類「つながった盤」（シードで決まる。variantSeed）：問題に wrap: true。左右の端、上下の端がつながり、どのマスからも4方向へ辺が出る
 * 辺は、横（マスの右へ出る辺）が r * width + c、縦（マスの下へ出る辺）が width * height + r * width + c。端の辺は、反対側のマスにつながる
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const EMPTY = 0;
export const LINE = 1;
export const CROSS = 2;

export const NONE = 0;
export const WHITE = 1;
export const BLACK = 2;

export const SIZES = { easy: 6, normal: 8, hard: 10 };
// 丸を外せるかを確かめるときの、場合分けの手数の上限（超えたら外さない。深い場合分けのいる問題にしない）
export const NODE_BUDGET = { normal: 300, hard: 700 };
// 丸を外す確かめの回数の上限（手数でなく回数で区切る。同じシードから同じ問題を作るため、時計は使わない）
const PRUNE_TRIES = { easy: 200, normal: 200, hard: 200 };

// ---------- 盤面の形 ----------

const geometryCache = new Map();
export function geometry(width, height, wrap = false) {
    const key = `${width}x${height}${wrap ? 'w' : ''}`;
    if (geometryCache.has(key)) return geometryCache.get(key);
    const across = wrap ? width : width - 1; // 1行の横の辺の数
    const down = wrap ? height : height - 1;
    const horizontal = height * across;
    const edgeCount = horizontal + down * width;
    const mod = (a, n) => ((a % n) + n) % n;
    const hEdge = (r, c) => {
        if (wrap) return mod(r, height) * width + mod(c, width);
        return r < 0 || r >= height || c < 0 || c >= width - 1 ? -1 : r * across + c;
    };
    const vEdge = (r, c) => {
        if (wrap) return horizontal + mod(r, height) * width + mod(c, width);
        return r < 0 || r >= height - 1 || c < 0 || c >= width ? -1 : horizontal + r * width + c;
    };
    const edgeEnds = [];
    for (let r = 0; r < height; r++) for (let c = 0; c < across; c++) edgeEnds.push([r * width + c, r * width + (c + 1) % width]);
    for (let r = 0; r < down; r++) for (let c = 0; c < width; c++) edgeEnds.push([r * width + c, ((r + 1) % height) * width + c]);
    const cellCount = width * height;
    // cellEdges[cell][方向]：そのマスから出る辺（盤の外なら -1）。far[cell][方向]：となりのマスから、同じ方向へ続く辺。next[cell][方向]：となりのマス
    const cellEdges = [];
    const far = [];
    const next = [];
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            cellEdges.push([vEdge(r - 1, c), hEdge(r, c), vEdge(r, c), hEdge(r, c - 1)]);
            far.push([vEdge(r - 2, c), hEdge(r, c + 1), vEdge(r + 1, c), hEdge(r, c - 2)]);
            next.push([[r - 1, c], [r, c + 1], [r + 1, c], [r, c - 1]].map(([y, x]) => (wrap || (x >= 0 && x < width && y >= 0 && y < height) ? mod(y, height) * width + mod(x, width) : -1)));
        }
    }
    const vertexEdges = cellEdges.map(edges => edges.filter(edge => edge >= 0));
    const geo = { width, height, wrap, horizontal, edgeCount, cellCount, edgeEnds, cellEdges, far, next, vertexEdges };
    geometryCache.set(key, geo);
    return geo;
}

export const geometryOf = (puzzle) => geometry(puzzle.width, puzzle.height, Boolean(puzzle.wrap));

// 丸ごとの、通り方の候補（その丸の決まりを満たす辺の組）。lines は線の辺、zeros は線のない辺
function patternsOf(geo, kind, cell) {
    const edges = geo.cellEdges[cell];
    const far = geo.far[cell];
    const around = edges.filter(edge => edge >= 0);
    const out = [];
    const add = (lines, extraZeros = []) => out.push({ lines, zeros: around.filter(edge => !lines.includes(edge)).concat(extraZeros) });
    if (kind === BLACK) {
        for (const h of [1, 3]) {
            for (const v of [0, 2]) {
                if (edges[h] < 0 || edges[v] < 0 || far[h] < 0 || far[v] < 0) continue;
                add([edges[h], edges[v], far[h], far[v]]);
            }
        }
    } else {
        for (const [a, b] of [[1, 3], [0, 2]]) {
            if (edges[a] < 0 || edges[b] < 0) continue;
            // 手前か先のどちらかで曲がる：となりのマスから同じ方向へ続く辺が、どちらかは線でない
            if (far[a] < 0 || far[b] < 0) add([edges[a], edges[b]]);
            else {
                add([edges[a], edges[b]], [far[a]]);
                add([edges[a], edges[b]], [far[b]]);
            }
        }
    }
    return out;
}

// 問題ごとの、丸の通り方の候補（解くたびに作らないよう、問題のオブジェクトごとに覚える）
const modelCache = new WeakMap();
export function modelOf(puzzle) {
    let model = modelCache.get(puzzle);
    if (!model) {
        const geo = geometryOf(puzzle);
        const pearlCells = [];
        const patterns = [];
        puzzle.pearls.forEach((kind, cell) => {
            if (!kind) return;
            pearlCells.push(cell);
            patterns.push({ cell, kind, list: patternsOf(geo, kind, cell) });
        });
        model = { geo, pearls: puzzle.pearls, pearlCells, patterns };
        modelCache.set(puzzle, model);
    }
    return model;
}

// ---------- 理屈で決める（解く・ヒント） ----------
// 解くときの値：-1 未定・0 ×・1 線

// マスごとの決まりを順に当てる。見つけるたびに onFound(found) を呼び、true を返したらそこで止まる（{ stopped: found }）
// 矛盾していれば { contradiction: true }、最後まで行けば null
function deduceLocal(model, e, onFound) {
    const { geo, patterns } = model;
    // マス：線は0本か2本
    for (let cell = 0; cell < geo.cellCount; cell++) {
        const edges = geo.vertexEdges[cell];
        let lines = 0;
        let unknown = 0;
        for (let k = 0; k < edges.length; k++) {
            const x = e[edges[k]];
            if (x === 1) lines++;
            else if (x < 0) unknown++;
        }
        if (lines > 2 || (lines === 1 && !unknown)) return { contradiction: true, cell };
        if (!unknown) continue;
        let found = null;
        if (lines === 2) found = { rule: 'cell-full', cell, edges: edges.filter(x => e[x] < 0), value: 0 };
        else if (lines === 1 && unknown === 1) found = { rule: 'cell-continue', cell, edges: edges.filter(x => e[x] < 0), value: 1 };
        else if (lines === 0 && unknown === 1) found = { rule: 'cell-dead', cell, edges: edges.filter(x => e[x] < 0), value: 0 };
        if (found && onFound(found)) return { stopped: found };
    }
    // 丸：通り方の候補のうち、今の線と食い違わないものすべてに共通する辺が決まる
    for (const { cell, kind, list } of patterns) {
        let lineCommon = null;
        let zeroCommon = null;
        let alive = 0;
        for (const p of list) {
            if (p.lines.some(x => e[x] === 0) || p.zeros.some(x => e[x] === 1)) continue;
            alive++;
            lineCommon = lineCommon ? lineCommon.filter(x => p.lines.includes(x)) : p.lines.slice();
            zeroCommon = zeroCommon ? zeroCommon.filter(x => p.zeros.includes(x)) : p.zeros.slice();
        }
        if (!alive) return { contradiction: true, cell, pearl: kind };
        const rule = kind === BLACK ? 'black' : 'white';
        const newLines = lineCommon.filter(x => e[x] < 0);
        if (newLines.length) {
            const found = { rule, cell, edges: newLines, value: 1 };
            if (onFound(found)) return { stopped: found };
        }
        const newZeros = zeroCommon.filter(x => e[x] < 0);
        if (newZeros.length) {
            const found = { rule, cell, edges: newZeros, value: 0 };
            if (onFound(found)) return { stopped: found };
        }
    }
    return null;
}

// 線のつながりを調べる。線の両端をつなぐ辺は、ほかに線が残るか、通っていない丸があれば ×。端のない輪ができていれば、残りは ×
function loopDeduction(model, e) {
    const { geo, pearlCells } = model;
    const degree = new Uint8Array(geo.cellCount);
    let total = 0;
    for (let edge = 0; edge < geo.edgeCount; edge++) {
        if (e[edge] !== 1) continue;
        total++;
        degree[geo.edgeEnds[edge][0]]++;
        degree[geo.edgeEnds[edge][1]]++;
    }
    if (!total) return null;
    const seen = new Uint8Array(geo.edgeCount);
    const lineEdgeAt = (v, except) => {
        for (const edge of geo.vertexEdges[v]) if (edge !== except && e[edge] === 1) return edge;
        return -1;
    };
    for (let v = 0; v < geo.cellCount; v++) {
        if (degree[v] !== 1) continue;
        let at = v;
        let edge = lineEdgeAt(v, -1);
        if (seen[edge]) continue;
        let length = 0;
        while (edge >= 0) {
            seen[edge] = 1;
            length++;
            const [a, b] = geo.edgeEnds[edge];
            at = a === at ? b : a;
            edge = degree[at] === 2 ? lineEdgeAt(at, edge) : -1;
        }
        const end = at;
        const closing = geo.vertexEdges[v].find(x => e[x] < 0 && (geo.edgeEnds[x][0] === end || geo.edgeEnds[x][1] === end));
        if (closing === undefined) continue;
        // ほかにも線があるなら、ここで閉じると輪が2つになる。この線だけなら、すべての丸を通っているときだけ閉じられる
        if (length < total || pearlCells.some(cell => degree[cell] === 0)) {
            return { rule: 'loop', cell: v, edges: [closing], value: 0 };
        }
    }
    // 端のない線（閉じた輪）があれば、それですべてでなければ矛盾。すべてなら、残りの辺は ×
    for (let edge = 0; edge < geo.edgeCount; edge++) {
        if (e[edge] !== 1 || seen[edge]) continue;
        let length = 0;
        let at = geo.edgeEnds[edge][0];
        let current = edge;
        while (current >= 0 && !seen[current]) {
            seen[current] = 1;
            length++;
            const [a, b] = geo.edgeEnds[current];
            at = a === at ? b : a;
            current = lineEdgeAt(at, current);
        }
        if (length < total) return { contradiction: true };
        const rest = [];
        for (let x = 0; x < geo.edgeCount; x++) if (e[x] < 0) rest.push(x);
        if (rest.length) return { rule: 'loop-done', edges: rest, value: 0 };
        return null;
    }
    return null;
}

// 1つの決まりから決まる辺を1組さがす。見つからなければ null、矛盾していれば { contradiction: true }
// preferLine なら、線が決まるものを先に返す（ヒント用）
export function findDeduction(model, e, { preferLine = false } = {}) {
    let fallback = null;
    const offer = (found) => {
        if (!preferLine || found.value === 1) return true;
        if (!fallback) fallback = found;
        return false;
    };
    const local = deduceLocal(model, e, offer);
    if (local?.contradiction) return local;
    if (local?.stopped) return local.stopped;
    const loop = loopDeduction(model, e);
    if (loop) {
        if (loop.contradiction) return loop;
        if (offer(loop)) return loop;
    }
    return fallback;
}

// 決まりを当てられるだけ当てる（e を書き換える）。矛盾すれば false（stuck を渡すと、行き詰まったマス { cell, pearl } を入れる）
export function propagate(model, e, stuck = null) {
    for (;;) {
        let changed = false;
        const local = deduceLocal(model, e, (found) => {
            for (const edge of found.edges) e[edge] = found.value;
            changed = true;
            return false;
        });
        if (local?.contradiction) {
            if (stuck) Object.assign(stuck, local);
            return false;
        }
        if (changed) continue;
        const loop = loopDeduction(model, e);
        if (!loop) return true;
        if (loop.contradiction) return false;
        for (const edge of loop.edges) e[edge] = loop.value;
    }
}

// ---------- 判定 ----------

// 線の辺（lines が真の辺）が、1つの輪になっていて、すべての丸の決まりを満たすか
export function isSolution(puzzle, lines) {
    const geo = geometryOf(puzzle);
    const degree = new Uint8Array(geo.cellCount);
    let total = 0;
    let startEdge = -1;
    for (let edge = 0; edge < geo.edgeCount; edge++) {
        if (!lines[edge]) continue;
        total++;
        startEdge = edge;
        degree[geo.edgeEnds[edge][0]]++;
        degree[geo.edgeEnds[edge][1]]++;
    }
    if (!total || degree.some(d => d !== 0 && d !== 2)) return false;
    for (let cell = 0; cell < puzzle.pearls.length; cell++) {
        const kind = puzzle.pearls[cell];
        if (!kind) continue;
        if (degree[cell] !== 2) return false;
        const turn = pearlTurn(geo, lines, cell);
        if (kind === BLACK ? turn !== 'bend' : turn !== 'straight') return false;
        const ends = lineDirections(geo, lines, cell).map(d => geo.far[cell][d]);
        const straightBeyond = ends.map(x => x >= 0 && Boolean(lines[x]));
        if (kind === BLACK ? !straightBeyond.every(Boolean) : straightBeyond.every(Boolean)) return false;
    }
    // 1つの輪か：1本からたどって、すべての線を通るか
    let length = 0;
    let at = geo.edgeEnds[startEdge][0];
    let current = startEdge;
    do {
        length++;
        const [a, b] = geo.edgeEnds[current];
        at = a === at ? b : a;
        current = geo.vertexEdges[at].find(edge => edge !== current && lines[edge]);
    } while (current !== startEdge && length <= total);
    return length === total;
}

// そのマスから線が出ている方向
export function lineDirections(geo, lines, cell) {
    const dirs = [];
    geo.cellEdges[cell].forEach((edge, d) => { if (edge >= 0 && lines[edge]) dirs.push(d); });
    return dirs;
}

// 線が2本出ているマスが、まっすぐ（'straight'）か曲がり（'bend'）か。2本でなければ null
export function pearlTurn(geo, lines, cell) {
    const dirs = lineDirections(geo, lines, cell);
    if (dirs.length !== 2) return null;
    return dirs[0] % 2 === dirs[1] % 2 ? 'straight' : 'bend';
}

// × と盤の端だけで、もう通れないとわかる丸。黒丸はたてとよこの両方に、白丸はどちらか一方の向きに、引ける所が要る
export function blockedPearls(puzzle, crossed) {
    const geo = geometryOf(puzzle);
    const open = (edge) => edge >= 0 && !crossed[edge];
    return puzzle.pearls.flatMap((kind, cell) => {
        if (!kind) return [];
        const edges = geo.cellEdges[cell];
        // 黒丸が d の向きへ出るには、そのマスの辺と、その先の辺の2本が要る。白丸は、向かい合う2辺が要る
        const reach = (d) => open(edges[d]) && open(geo.far[cell][d]);
        const possible = kind === BLACK
            ? (reach(0) || reach(2)) && (reach(1) || reach(3))
            : (open(edges[0]) && open(edges[2])) || (open(edges[1]) && open(edges[3]));
        return possible ? [] : [cell];
    });
}

// 決まりを満たし終えた丸（黒丸：曲がって両方の先もまっすぐ。白丸：まっすぐ通り、どちらかの隣で曲がっている）
export function pearlsDone(puzzle, lines) {
    const geo = geometryOf(puzzle);
    return puzzle.pearls.flatMap((kind, cell) => {
        if (!kind) return [];
        const turn = pearlTurn(geo, lines, cell);
        const dirs = lineDirections(geo, lines, cell);
        const straightOn = (d) => geo.far[cell][d] >= 0 && Boolean(lines[geo.far[cell][d]]);
        const done = kind === BLACK
            ? turn === 'bend' && dirs.every(straightOn)
            : turn === 'straight' && dirs.some(d => pearlTurn(geo, lines, geo.next[cell][d]) === 'bend');
        return done ? [cell] : [];
    });
}

// 丸の決まりに、いま線が引かれている分だけで、もう合わないとわかるマス
export function pearlProblems(puzzle, lines) {
    const geo = geometryOf(puzzle);
    const problems = [];
    // d の方向のとなりのマスから、同じ方向へまっすぐ続いているか
    const goesStraight = (cell, d) => geo.far[cell][d] >= 0 && Boolean(lines[geo.far[cell][d]]);
    puzzle.pearls.forEach((kind, cell) => {
        if (!kind) return;
        const dirs = lineDirections(geo, lines, cell);
        if (dirs.length > 2) return;
        const turn = pearlTurn(geo, lines, cell);
        if (kind === BLACK) {
            if (turn === 'straight') return problems.push(cell);
            // 線の向かう先のマスが、2本そろっているのにまっすぐでない（先がない・曲がっている）
            const lineCount = (n) => geo.vertexEdges[n].filter(edge => lines[edge]).length;
            if (dirs.some(d => geo.far[cell][d] < 0 || (lineCount(geo.next[cell][d]) === 2 && !goesStraight(cell, d)))) problems.push(cell);
        } else if (turn === 'bend' || (turn === 'straight' && dirs.every(d => goesStraight(cell, d)))) {
            problems.push(cell);
        }
    });
    return problems;
}

// ---------- 解く（解の数を limit まで数える） ----------

// 理屈と場合分けで解く。start は始めの値（省けば何も決まっていない）
export function countSolutions(puzzle, limit = 2, { maxNodes = 200_000, start = null } = {}) {
    const model = modelOf(puzzle);
    const { geo } = model;
    let count = 0;
    let first = null;
    let nodes = 0;
    const e0 = start ? Int8Array.from(start) : new Int8Array(geo.edgeCount).fill(-1);

    // 場合分けする辺：線の端のマスから伸びる辺を先に、次に丸のそばの辺を選ぶ（すぐに決まりやすい）
    const pickEdge = (e) => {
        let any = -1;
        let nearPearl = -1;
        for (let v = 0; v < geo.cellCount; v++) {
            let lines = 0;
            let unknown = -1;
            for (const edge of geo.vertexEdges[v]) {
                if (e[edge] === 1) lines++;
                else if (e[edge] < 0) unknown = edge;
            }
            if (lines === 1 && unknown >= 0) return unknown;
            if (unknown >= 0) {
                if (any < 0) any = unknown;
                if (nearPearl < 0 && puzzle.pearls[v]) nearPearl = unknown;
            }
        }
        return nearPearl >= 0 ? nearPearl : any;
    };

    const search = (e) => {
        if (count >= limit || ++nodes > maxNodes) return;
        const edge = pickEdge(e);
        if (edge < 0) {
            if (!isSolution(puzzle, e)) return;
            count++;
            if (!first) first = e.slice();
            return;
        }
        for (const value of [1, 0]) {
            const next = e.slice();
            next[edge] = value;
            if (propagate(model, next)) search(next);
            if (count >= limit) return;
        }
    };

    if (propagate(model, e0)) search(e0);
    return { count, edges: first ? Array.from(first) : null, complete: nodes <= maxNodes };
}

// 理屈だけ（場合分けなし）で全部決まるか
export function solvesByLogic(puzzle) {
    const model = modelOf(puzzle);
    const e = new Int8Array(model.geo.edgeCount).fill(-1);
    return propagate(model, e) && !e.includes(-1) && isSolution(puzzle, e);
}

// ---------- 生成 ----------

// 全部のマスを通る1つの輪（size は偶数）：(size/2)² 個の2×2のブロックそれぞれの周りの輪を、ランダムな全域木の辺ごとにつなぐ
function hamiltonianLoop(size, random) {
    const geo = geometry(size, size);
    const m = size / 2;
    const lines = new Uint8Array(geo.edgeCount);
    const h = (r, c) => r * (size - 1) + c;
    const v = (r, c) => geo.horizontal + r * size + c;
    for (let R = 0; R < m; R++) {
        for (let C = 0; C < m; C++) {
            const r = 2 * R;
            const c = 2 * C;
            lines[h(r, c)] = lines[h(r + 1, c)] = lines[v(r, c)] = lines[v(r, c + 1)] = 1;
        }
    }
    // ランダムな全域木（Prim）
    const inTree = new Uint8Array(m * m);
    const frontier = [];
    const addFrontier = (block) => {
        const R = Math.floor(block / m);
        const C = block % m;
        if (C + 1 < m) frontier.push([block, block + 1]);
        if (C > 0) frontier.push([block, block - 1]);
        if (R + 1 < m) frontier.push([block, block + m]);
        if (R > 0) frontier.push([block, block - m]);
    };
    const first = randomInt(random, m * m);
    inTree[first] = 1;
    addFrontier(first);
    while (frontier.length) {
        const [from, to] = frontier.splice(randomInt(random, frontier.length), 1)[0];
        if (inTree[to]) continue;
        inTree[to] = 1;
        addFrontier(to);
        const R = Math.floor(from / m);
        const C = from % m;
        const r = 2 * R;
        const c = 2 * C;
        if (to === from + 1) {
            lines[v(r, c + 1)] = lines[v(r + 1, c + 1)] = lines[v(r, c + 2)] = lines[v(r + 1, c + 2)] = 0;
            lines[h(r, c + 1)] = lines[h(r + 1, c + 1)] = 1;
        } else if (to === from - 1) {
            lines[v(r, c)] = lines[v(r + 1, c)] = lines[v(r, c - 1)] = lines[v(r + 1, c - 1)] = 0;
            lines[h(r, c - 1)] = lines[h(r + 1, c - 1)] = 1;
        } else if (to === from + m) {
            lines[h(r + 1, c)] = lines[h(r + 1, c + 1)] = lines[h(r + 2, c)] = lines[h(r + 2, c + 1)] = 0;
            lines[v(r + 1, c)] = lines[v(r + 1, c + 1)] = 1;
        } else {
            lines[h(r, c)] = lines[h(r, c + 1)] = lines[h(r - 1, c)] = lines[h(r - 1, c + 1)] = 0;
            lines[v(r - 1, c)] = lines[v(r - 1, c + 1)] = 1;
        }
    }
    return lines;
}

// 端のない盤の輪にする：端のある盤の輪を、たてと横にでたらめにずらす（端をまたぐ線ができる）
function shiftLoop(size, lines, random) {
    const flat = geometry(size, size);
    const torus = geometry(size, size, true);
    const dx = 1 + randomInt(random, size - 1);
    const dy = 1 + randomInt(random, size - 1);
    const moved = (cell) => ((Math.floor(cell / size) + dy) % size) * size + ((cell % size) + dx) % size;
    const out = new Uint8Array(torus.edgeCount);
    flat.edgeEnds.forEach(([a, b], edge) => {
        if (!lines[edge]) return;
        const from = moved(a);
        const to = moved(b);
        out[torus.vertexEdges[from].find(x => torus.edgeEnds[x].includes(to))] = 1;
    });
    return out;
}

// 盤の種類はシードの置き場で分ける。ふだんの乱数のシード（2^32 未満）はふつうの盤
const WRAP_BASE = 2 ** 40;
export const variantSeed = (variant, seed) => (variant === 'wrap' ? WRAP_BASE : 0) + (seed >>> 0);
export const variantOfSeed = (seed) => (Number(seed) >= WRAP_BASE ? 'wrap' : 'standard');
// つながった盤は端の手がかりがないので、小さめにする
export const WRAP_SIZES = { easy: 6, normal: 6, hard: 8 };
const WRAP_EASY_BUDGET = 40;

// 輪（lines）に付けられる丸：まっすぐ通るマスで、手前か先が曲がりなら白。曲がるマスで、前後がどちらもまっすぐなら黒
function eligiblePearls(geo, lines) {
    const pearls = new Array(geo.cellCount).fill(NONE);
    for (let cell = 0; cell < geo.cellCount; cell++) {
        const turn = pearlTurn(geo, lines, cell);
        if (!turn) continue;
        const dirs = lineDirections(geo, lines, cell);
        const beyond = dirs.map(d => geo.far[cell][d] >= 0 && Boolean(lines[geo.far[cell][d]]));
        if (turn === 'bend') pearls[cell] = beyond.every(Boolean) ? BLACK : NONE;
        else pearls[cell] = beyond.every(Boolean) ? NONE : WHITE;
    }
    return pearls;
}

// 同じシードと難しさからは、同じ問題になる
// 全部のマスを通る輪を作り、付けられる丸をすべて付けて、解が1つなら、解が1つのままの丸を外していく
// やさしいは、場合分けなしの理屈だけで解ける問題にする。時計は使わず、確かめる回数と場合分けの手数で区切る
export function generate(seed, difficulty = 'normal') {
    const wrap = variantOfSeed(seed) === 'wrap';
    const sizes = wrap ? WRAP_SIZES : SIZES;
    const size = sizes[difficulty] ?? sizes.normal;
    const random = createRandom(seed);
    const geo = geometry(size, size, wrap);
    // つながった盤は端の手がかりがなく、理屈だけでは決まりにくいので、やさしいも少しの場合分けで確かめる
    const budget = wrap && difficulty === 'easy' ? WRAP_EASY_BUDGET : (NODE_BUDGET[difficulty] ?? NODE_BUDGET.normal);
    const tries = PRUNE_TRIES[difficulty] ?? PRUNE_TRIES.normal;
    for (let attempt = 0; attempt < 200; attempt++) {
        const lines = wrap ? shiftLoop(size, hamiltonianLoop(size, random), random) : hamiltonianLoop(size, random);
        const pearls = eligiblePearls(geo, lines);
        const puzzle = { width: size, height: size, pearls, ...(wrap ? { wrap: true } : {}) };
        const unique = difficulty === 'easy' && !wrap
            ? () => solvesByLogic({ ...puzzle })
            : () => { const result = countSolutions({ ...puzzle }, 2, { maxNodes: budget }); return result.complete && result.count === 1; };
        if (!unique()) continue;
        // 白丸を先に外す（黒丸のほうが手がかりが強く、残すと白丸ばかりの問題にならない）
        const cellsOf = (kind) => shuffle(pearls.flatMap((k, cell) => (k === kind ? [cell] : [])), random);
        const order = [...cellsOf(WHITE), ...cellsOf(BLACK)];
        for (const cell of order.slice(0, tries)) {
            const keep = pearls[cell];
            pearls[cell] = NONE;
            if (!unique()) pearls[cell] = keep;
        }
        return puzzle;
    }
    throw new Error('ましゅの問題を作れませんでした');
}
