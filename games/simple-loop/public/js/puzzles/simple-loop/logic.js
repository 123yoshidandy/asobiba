/**
 * シンプルループ（Simple Loop）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：黒マス（通れないマス）以外の、すべてのマスを1回ずつ通る1つの輪を、マスの中心を結ぶ縦横の線で作る（交わらず、枝分かれしない）
 * 問題：{ width, height, blocks: [黒マスの番号 …] }（マスは左上から行ごとの番号。blocks は小さい順）
 * 状態：{ edges: [0 未定・1 線・2 × …]（辺ごと）}
 * 入力：{ edges: [辺…], value: 0|1|2 }（黒マスにつながる辺は付けられない）
 *
 * 辺は、となり合うマスの中心を結ぶ。横の辺（上から r 行目の、左から c 番目と c+1 番目の間）が r * (width - 1) + c、
 * その後に縦の辺（上から r 番目と r+1 番目の行の間の、左から c 列目）が height * (width - 1) + r * width + c
 * 方向は 0 上・1 右・2 下・3 左
 */

import { createRandom, randomInt } from '../../random.js';

// 辺の印
export const EMPTY = 0;
export const LINE = 1;
export const CROSS = 2;

export const SIZES = { easy: 5, normal: 7, hard: 9 };
// 解が1つか確かめるときの、場合分けの手数の上限（超えたら、その問題は使わない。深い場合分けのいる問題にしない）
export const NODE_BUDGET = { normal: 200, hard: 600 };

// ---------- 盤面の形 ----------

const geometryCache = new Map();
export function geometry(width, height) {
    const key = `${width}x${height}`;
    if (geometryCache.has(key)) return geometryCache.get(key);
    const horizontal = height * (width - 1);
    const edgeCount = horizontal + (height - 1) * width;
    const hEdge = (r, c) => (r < 0 || r >= height || c < 0 || c >= width - 1 ? -1 : r * (width - 1) + c);
    const vEdge = (r, c) => (r < 0 || r >= height - 1 || c < 0 || c >= width ? -1 : horizontal + r * width + c);
    const edgeEnds = [];
    for (let r = 0; r < height; r++) for (let c = 0; c < width - 1; c++) edgeEnds.push([r * width + c, r * width + c + 1]);
    for (let r = 0; r < height - 1; r++) for (let c = 0; c < width; c++) edgeEnds.push([r * width + c, (r + 1) * width + c]);
    const cellCount = width * height;
    const cellEdges = []; // cellEdges[マス][方向]：そのマスから出る辺（盤の外なら -1）
    const next = []; // next[マス][方向]：となりのマス（盤の外なら -1）
    for (let r = 0; r < height; r++) {
        for (let c = 0; c < width; c++) {
            cellEdges.push([vEdge(r - 1, c), hEdge(r, c), vEdge(r, c), hEdge(r, c - 1)]);
            next.push([r > 0 ? (r - 1) * width + c : -1, c < width - 1 ? r * width + c + 1 : -1, r < height - 1 ? (r + 1) * width + c : -1, c > 0 ? r * width + c - 1 : -1]);
        }
    }
    const vertexEdges = cellEdges.map(edges => edges.filter(edge => edge >= 0));
    const neighbors = next.map(cells => cells.filter(cell => cell >= 0));
    const geo = { width, height, horizontal, edgeCount, cellCount, edgeEnds, cellEdges, next, vertexEdges, neighbors };
    geometryCache.set(key, geo);
    return geo;
}

export const geometryOf = (puzzle) => geometry(puzzle.width, puzzle.height);

// 問題ごとの、解くための道具（解くたびに作らないよう、問題のオブジェクトごとに覚える）
const modelCache = new WeakMap();
export function modelOf(puzzle) {
    let model = modelCache.get(puzzle);
    if (!model) {
        const geo = geometryOf(puzzle);
        const isBlock = new Uint8Array(geo.cellCount);
        puzzle.blocks.forEach(cell => { isBlock[cell] = 1; });
        // 黒マスにつながる辺は、線にならない
        const blocked = new Uint8Array(geo.edgeCount);
        geo.edgeEnds.forEach(([a, b], edge) => { if (isBlock[a] || isBlock[b]) blocked[edge] = 1; });
        const free = [];
        for (let cell = 0; cell < geo.cellCount; cell++) if (!isBlock[cell]) free.push(cell);
        model = { geo, isBlock, blocked, free, freeCount: free.length };
        modelCache.set(puzzle, model);
    }
    return model;
}

// ---------- 判定 ----------

// 線の辺（lines が真の辺）が、ルールどおりの解か：白マスはすべて線が2本、黒マスは0本、全体で1つの輪
export function evaluate(puzzle, lines) {
    const { geo, isBlock, freeCount } = modelOf(puzzle);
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
    if (!total || total !== freeCount) return false;
    for (let cell = 0; cell < geo.cellCount; cell++) {
        if (degree[cell] !== (isBlock[cell] ? 0 : 2)) return false;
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

// ---------- 理屈で決める（解く・ヒント） ----------
// 解くときの値：辺 e は -1 未定・0 ×・1 線

export function startState(model) {
    const { geo, blocked } = model;
    const e = new Int8Array(geo.edgeCount).fill(-1);
    blocked.forEach((flag, edge) => { if (flag) e[edge] = 0; });
    return { e };
}

const cloneState = (s) => ({ e: s.e.slice() });

// 見つけた決まりを当てる
export function applyFound(s, found) {
    for (const edge of found.edges) s.e[edge] = found.value;
}

// マスごとの決まりを順に当てる。見つけるたびに onFound(found) を呼び、true を返したらそこで止まる（{ stopped: found }）
// 矛盾していれば { contradiction: true }、最後まで行けば null
// found：{ rule, edges, value, focus（理由になるマス）}
function deduceLocal(model, s, onFound) {
    const { geo } = model;
    const { e } = s;
    for (const cell of model.free) {
        const edges = geo.vertexEdges[cell];
        let lines = 0;
        let unknown = 0;
        for (let k = 0; k < edges.length; k++) {
            const x = e[edges[k]];
            if (x === 1) lines++;
            else if (x < 0) unknown++;
        }
        if (lines > 2 || lines + unknown < 2) return { contradiction: true };
        if (!unknown) continue;
        let found = null;
        if (lines === 2) found = { rule: 'cell-full', focus: cell, edges: edges.filter(x => e[x] < 0), value: 0 };
        else if (lines + unknown === 2) found = { rule: lines === 1 ? 'cell-continue' : 'cell-pair', focus: cell, edges: edges.filter(x => e[x] < 0), value: 1 };
        if (found && onFound(found)) return { stopped: found };
    }
    return null;
}

// 線のつながりを調べる。線の両端をつなぐ辺は、輪になっても全部のマスを通らないなら ×。全部のマスを通る輪ができていれば、残りは ×
function loopDeduction(model, s) {
    const { geo, freeCount } = model;
    const { e } = s;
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
        // つなぐと、length + 1 マスの輪ができる
        if (length + 1 < freeCount) return { rule: 'loop', focus: v, edges: [closing], value: 0 };
    }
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
        // 閉じた輪が、全部のマスを通っていなければ矛盾
        if (length < freeCount || length < total) return { contradiction: true };
        const rest = [];
        for (let x = 0; x < geo.edgeCount; x++) if (e[x] < 0) rest.push(x);
        if (rest.length) return { rule: 'loop-done', edges: rest, value: 0 };
        return null;
    }
    return null;
}

// 画面に出す決まりを1つさがす（s は書き換えない）。なければ null、矛盾していれば { contradiction: true }
export function findDeduction(model, s) {
    const local = deduceLocal(model, s, () => true);
    if (local?.contradiction) return local;
    if (local?.stopped) return local.stopped;
    return loopDeduction(model, s);
}

// 決まりを当てられるだけ当てる（s を書き換える）。矛盾すれば false
export function propagate(model, s) {
    for (;;) {
        let changed = false;
        const local = deduceLocal(model, s, (found) => {
            applyFound(s, found);
            changed = true;
            return false;
        });
        if (local?.contradiction) return false;
        if (changed) continue;
        const loop = loopDeduction(model, s);
        if (!loop) return true;
        if (loop.contradiction) return false;
        applyFound(s, loop);
    }
}

// ---------- 解く（解の数を limit まで数える） ----------

// 理屈と場合分けで解く。start は始めの状態（{ e }。省けば何も決まっていない）
export function countSolutions(puzzle, limit = 2, { maxNodes = 200_000, start = null } = {}) {
    const model = modelOf(puzzle);
    const { geo } = model;
    let count = 0;
    let first = null;
    let nodes = 0;
    const s0 = start ? cloneState(start) : startState(model);

    // 場合分けする辺：線の端のマスから伸びる辺を先に、なければ未定の辺のどれか
    const pick = (s) => {
        const { e } = s;
        let anyEdge = -1;
        for (const v of model.free) {
            let lines = 0;
            let unknown = -1;
            for (const edge of geo.vertexEdges[v]) {
                if (e[edge] === 1) lines++;
                else if (e[edge] < 0) unknown = edge;
            }
            if (lines === 1 && unknown >= 0) return unknown;
            if (unknown >= 0 && anyEdge < 0) anyEdge = unknown;
        }
        return anyEdge;
    };

    const search = (s) => {
        if (count >= limit || ++nodes > maxNodes) return;
        const edge = pick(s);
        if (edge < 0) {
            if (!evaluate(puzzle, Array.from(s.e, x => x === 1))) return;
            count++;
            if (!first) first = s.e.slice();
            return;
        }
        for (const value of [1, 0]) {
            const next = cloneState(s);
            next.e[edge] = value;
            if (propagate(model, next)) search(next);
            if (count >= limit) return;
        }
    };

    if (propagate(model, s0)) search(s0);
    return {
        count,
        // 答え：辺ごとに 1 線・0 ×
        edges: first ? Array.from(first) : null,
        complete: nodes <= maxNodes,
        nodes
    };
}

// 理屈だけ（場合分けなし）で全部決まるか
export function solvesByLogic(puzzle) {
    const model = modelOf(puzzle);
    const s = startState(model);
    return propagate(model, s) && !s.e.includes(-1) && evaluate(puzzle, Array.from(s.e, x => x === 1));
}

// ---------- 生成 ----------

// 小さい輪から、辺を外側へ2マス押し出して広げていく（目標のマスの数になるか、押し出せなくなるまで）。輪のマスの並びを返す
// 押し出した2マスは、押し出し元のほかの輪のマスにとなり合わせない（幅1の細い輪になる）
function growLoop(size, random, geo, target) {
    const used = new Uint8Array(size * size);
    const r0 = randomInt(random, size - 1);
    const c0 = randomInt(random, size - 1);
    const loop = [r0 * size + c0, r0 * size + c0 + 1, (r0 + 1) * size + c0 + 1, (r0 + 1) * size + c0];
    loop.forEach(cell => { used[cell] = 1; });
    const touches = (cell, anchor) => geo.neighbors[cell].some(n => used[n] && n !== anchor);
    for (;;) {
        const moves = [];
        for (let i = 0; i < loop.length; i++) {
            const p = loop[i];
            const q = loop[(i + 1) % loop.length];
            for (let d = 0; d < 4; d++) {
                const p2 = geo.next[p][d];
                const q2 = geo.next[q][d];
                if (p2 < 0 || q2 < 0 || p2 === q || q2 === p || used[p2] || used[q2]) continue;
                if (touches(p2, p) || touches(q2, q)) continue;
                moves.push([i, p2, q2]);
            }
        }
        if (!moves.length || loop.length >= target) return loop;
        const [i, p2, q2] = moves[randomInt(random, moves.length)];
        loop.splice(i + 1, 0, p2, q2);
        used[p2] = used[q2] = 1;
    }
}

// 同じシードと難しさからは、同じ問題になる
// 細い輪を作り、輪の通らないマスをすべて黒マスにした問題から始める（解が1つになりやすい）。
// そこから、黒マスを2つ（縦横に色分けした市松模様で、色が違うもの）ずつ白マスに戻していき、解が1つのままなら戻したままにする（黒マスが減るほど難しい）
// やさしいは、場合分けなしの理屈だけで解ける問題にする。むずかしいは、場合分けがいる問題を選ぶ。時計は使わず、確かめる回数と場合分けの手数で区切る
export function generate(seed, difficulty = 'normal') {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const random = createRandom(seed);
    const geo = geometry(size, size);
    const cells = size * size;
    const budget = NODE_BUDGET[difficulty] ?? NODE_BUDGET.normal;
    const build = (block) => ({ width: size, height: size, blocks: Array.from({ length: cells }, (_, cell) => cell).filter(cell => block[cell]) });
    const acceptable = (puzzle) => {
        if (difficulty === 'easy') return solvesByLogic(puzzle);
        const result = countSolutions(puzzle, 2, { maxNodes: budget });
        return result.complete && result.count === 1;
    };
    const parity = (cell) => ((cell % size) + Math.floor(cell / size)) & 1;
    // 戻したあとの黒マスの数の下限（これ以上は減らさない）
    const floor = Math.max(2, Math.round(cells * (difficulty === 'easy' ? 0.2 : difficulty === 'normal' ? 0.12 : 0.08)));
    let fallback = null;
    for (let attempt = 0; attempt < 80; attempt++) {
        const loop = growLoop(size, random, geo, Math.round(cells * (0.6 + random() * 0.3)));
        const block = new Uint8Array(cells).fill(1);
        loop.forEach(cell => { block[cell] = 0; });
        if (!acceptable(build(block))) continue;
        let blocks = block.reduce((sum, x) => sum + x, 0);
        for (let tries = 0; tries < 30 && blocks > floor; tries++) {
            const list = Array.from({ length: cells }, (_, cell) => cell).filter(cell => block[cell]);
            const a = list[randomInt(random, list.length)];
            const others = list.filter(cell => parity(cell) !== parity(a));
            if (!others.length) continue;
            const near = others.filter(cell => Math.abs((cell % size) - (a % size)) + Math.abs(Math.floor(cell / size) - Math.floor(a / size)) <= 3);
            const pool = near.length ? near : others;
            const b = pool[randomInt(random, pool.length)];
            block[a] = block[b] = 0;
            if (acceptable(build(block))) blocks -= 2;
            else { block[a] = block[b] = 1; }
        }
        const puzzle = build(block);
        if (puzzle.blocks.length < 1) continue;
        if (difficulty !== 'hard' || !solvesByLogic(puzzle)) return puzzle;
        fallback ??= puzzle;
    }
    if (fallback) return fallback;
    throw new Error('シンプルループの問題を作れませんでした');
}
