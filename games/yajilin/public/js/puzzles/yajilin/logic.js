/**
 * ヤジリン（Yajilin）のロジック。DOM に触れない（サーバーとテストでもそのまま動く）
 *
 * ルール：ヒントのマス（矢印と数字）以外のマスのうち、いくつかを黒く塗る。黒マスは縦横にとなり合わない。
 *   矢印のマスは、矢印の向きにある（盤の端までの）黒マスの数が、数字と同じ。
 *   黒マスでもヒントのマスでもない「白マス」を、すべて1回ずつ通る1つの輪を、マスの中心を結ぶ縦横の線で作る（交わらず、枝分かれしない）
 * 問題：{ width, height, clues: [[マス, 向き, 数字] …] }（向きは 0 上・1 右・2 下・3 左。マスは左上から行ごとの番号。マスの番号の順）
 * 状態：{ cells: [0 なし・1 黒・2 白の点 …]（マスごと）, edges: [0 未定・1 線・2 × …]（辺ごと）}
 *   白の点は、「ここは白（線が通る）」というメモで、判定には、黒マスでないことだけが効く
 * 入力：{ cells: [マス…], cellValue: 0|1|2, edges: [辺…], value: 0|1|2 }（cells と edges はどちらか一方だけでもよい。ヒントのマスの印と、ヒントのマスにつながる辺は付けられない）
 *
 * 辺は、となり合うマスの中心を結ぶ。横の辺（上から r 行目の、左から c 番目と c+1 番目の間）が r * (width - 1) + c、
 * その後に縦の辺（上から r 番目と r+1 番目の行の間の、左から c 列目）が height * (width - 1) + r * width + c
 * 方向は 0 上・1 右・2 下・3 左
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

// 辺の印
export const EMPTY = 0;
export const LINE = 1;
export const CROSS = 2;
// マスの印
export const BLACK = 1;
export const DOT = 2;

export const SIZES = { easy: 5, normal: 7, hard: 9 };
// 解が1つか確かめるときの、場合分けの手数の上限（超えたら、その問題は使わない。深い場合分けのいる問題にしない）
export const NODE_BUDGET = { normal: 150, hard: 400 };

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
        const isClue = new Uint8Array(geo.cellCount);
        const clues = puzzle.clues.map(([cell, dir, n]) => {
            isClue[cell] = 1;
            const ray = [];
            if (dir >= 0) for (let at = geo.next[cell][dir]; at >= 0; at = geo.next[at][dir]) ray.push(at);
            return { cell, dir, n, ray };
        });
        // ヒントのマスにつながる辺は、線にならない
        const blocked = new Uint8Array(geo.edgeCount);
        geo.edgeEnds.forEach(([a, b], edge) => { if (isClue[a] || isClue[b]) blocked[edge] = 1; });
        const free = [];
        for (let cell = 0; cell < geo.cellCount; cell++) if (!isClue[cell]) free.push(cell);
        model = { geo, isClue, clues, blocked, free };
        modelCache.set(puzzle, model);
    }
    return model;
}

// ---------- 判定 ----------

// 線の辺（lines が真の辺）が、ルールどおりの解か。黒マスは、線の通らない（ヒントでない）マス
// 返すのは { ok, black }（black は黒マスの印。ok でないときは null）
export function evaluate(puzzle, lines) {
    const model = modelOf(puzzle);
    const { geo, isClue, clues } = model;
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
    const fail = { ok: false, black: null };
    if (!total) return fail;
    const black = new Uint8Array(geo.cellCount);
    for (let cell = 0; cell < geo.cellCount; cell++) {
        if (isClue[cell]) {
            if (degree[cell]) return fail;
        } else if (degree[cell] === 0) black[cell] = 1;
        else if (degree[cell] !== 2) return fail;
    }
    for (let cell = 0; cell < geo.cellCount; cell++) {
        if (black[cell] && geo.neighbors[cell].some(n => black[n])) return fail;
    }
    for (const { n, ray } of clues) {
        if (ray.reduce((sum, cell) => sum + black[cell], 0) !== n) return fail;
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
    return length === total ? { ok: true, black } : fail;
}

// ---------- 理屈で決める（解く・ヒント） ----------
// 解くときの値：辺 e は -1 未定・0 ×・1 線。マス c は -1 未定・0 白・1 黒・2 ヒントのマス

export function startState(model) {
    const { geo, isClue, blocked } = model;
    const e = new Int8Array(geo.edgeCount).fill(-1);
    blocked.forEach((flag, edge) => { if (flag) e[edge] = 0; });
    const c = new Int8Array(geo.cellCount).fill(-1);
    isClue.forEach((flag, cell) => { if (flag) c[cell] = 2; });
    return { e, c };
}

const cloneState = (s) => ({ e: s.e.slice(), c: s.c.slice() });

// 見つけた決まりを当てる
export function applyFound(s, found) {
    if (found.edges) for (const edge of found.edges) s.e[edge] = found.value;
    if (found.cells) for (const cell of found.cells) s.c[cell] = found.cellValue;
}

// マスごと・矢印ごとの決まりを順に当てる。見つけるたびに onFound(found) を呼び、true を返したらそこで止まる（{ stopped: found }）
// 矛盾していれば { contradiction: true }、最後まで行けば null
// found：{ rule, edges?, value?, cells?, cellValue?, focus（理由になるマス）, silent（白と決まっただけ。画面には出さない）}
function deduceLocal(model, s, onFound) {
    const { geo, isClue, clues } = model;
    const { e, c } = s;
    for (const cell of model.free) {
        const edges = geo.vertexEdges[cell];
        let lines = 0;
        let unknown = 0;
        for (let k = 0; k < edges.length; k++) {
            const x = e[edges[k]];
            if (x === 1) lines++;
            else if (x < 0) unknown++;
        }
        if (lines > 2) return { contradiction: true };
        const color = c[cell];
        if (color === 1) {
            if (lines) return { contradiction: true };
            if (unknown) {
                const found = { rule: 'black-cell', focus: cell, edges: edges.filter(x => e[x] < 0), value: 0 };
                if (onFound(found)) return { stopped: found };
            }
            for (const n of geo.neighbors[cell]) {
                if (isClue[n]) continue;
                if (c[n] === 1) return { contradiction: true };
                if (c[n] < 0) {
                    const found = { rule: 'black-next', focus: cell, cells: [n], cellValue: 0, silent: true };
                    if (onFound(found)) return { stopped: found };
                }
            }
            continue;
        }
        const available = lines + unknown;
        if (color === 0) {
            if (available < 2) return { contradiction: true };
            if (unknown) {
                let found = null;
                if (lines === 2) found = { rule: 'cell-full', focus: cell, edges: edges.filter(x => e[x] < 0), value: 0 };
                else if (available === 2) found = { rule: lines === 1 ? 'cell-continue' : 'cell-pair', focus: cell, edges: edges.filter(x => e[x] < 0), value: 1 };
                if (found && onFound(found)) return { stopped: found };
            }
        } else if (lines) {
            const found = { rule: 'line-white', focus: cell, cells: [cell], cellValue: 0, silent: true };
            if (onFound(found)) return { stopped: found };
        } else if (available < 2) {
            const found = { rule: 'dead-end', focus: cell, cells: [cell], cellValue: 1 };
            if (onFound(found)) return { stopped: found };
        }
    }
    // 矢印：向きにある黒マスの数が、数字になる
    for (const { cell, n, ray } of clues) {
        let blacks = 0;
        const unknown = [];
        for (const x of ray) {
            if (c[x] === 1) blacks++;
            else if (c[x] < 0) unknown.push(x);
        }
        if (blacks > n || blacks + unknown.length < n) return { contradiction: true };
        if (!unknown.length) continue;
        let found = null;
        if (blacks === n) found = { rule: 'arrow-full', focus: cell, cells: unknown, cellValue: 0, silent: true };
        else if (blacks + unknown.length === n) found = { rule: 'arrow-all', focus: cell, cells: unknown, cellValue: 1 };
        if (found && onFound(found)) return { stopped: found };
    }
    return null;
}

// 線のつながりを調べる。線の両端をつなぐ辺は、ほかに線が残るか、線の通っていない白マスがあれば ×。端のない輪ができていれば、残りは ×
function loopDeduction(model, s) {
    const { geo } = model;
    const { e, c } = s;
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
    const whiteLeft = () => model.free.some(cell => c[cell] === 0 && degree[cell] === 0);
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
        if (length < total || whiteLeft()) return { rule: 'loop', focus: v, edges: [closing], value: 0 };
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
        if (length < total) return { contradiction: true };
        const rest = [];
        for (let x = 0; x < geo.edgeCount; x++) if (e[x] < 0) rest.push(x);
        if (rest.length) return { rule: 'loop-done', edges: rest, value: 0 };
        return null;
    }
    return null;
}

// 画面に出す決まりを1つさがす（白と決まっただけのものは、先に当てて進める。s は書き換える）。なければ null、矛盾していれば { contradiction: true }
export function findDeduction(model, s) {
    for (;;) {
        let changed = false;
        const local = deduceLocal(model, s, (found) => {
            if (!found.silent) return true;
            applyFound(s, found);
            changed = true;
            return false;
        });
        if (local?.contradiction) return local;
        if (local?.stopped) return local.stopped;
        if (changed) continue;
        const loop = loopDeduction(model, s);
        if (!loop) return null;
        return loop;
    }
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

// 理屈と場合分けで解く。start は始めの状態（{ e, c }。省けば何も決まっていない）
export function countSolutions(puzzle, limit = 2, { maxNodes = 200_000, start = null } = {}) {
    const model = modelOf(puzzle);
    const { geo } = model;
    let count = 0;
    let first = null;
    let nodes = 0;
    const s0 = start ? cloneState(start) : startState(model);

    // 場合分けするもの：線の端のマスから伸びる辺を先に、次に未定のマスの色、最後にのこりの辺
    const pick = (s) => {
        const { e, c } = s;
        let unknownCell = -1;
        let anyEdge = -1;
        for (const v of model.free) {
            let lines = 0;
            let unknown = -1;
            for (const edge of geo.vertexEdges[v]) {
                if (e[edge] === 1) lines++;
                else if (e[edge] < 0) unknown = edge;
            }
            if (lines === 1 && unknown >= 0) return { edge: unknown };
            if (c[v] < 0 && unknownCell < 0) unknownCell = v;
            if (unknown >= 0 && anyEdge < 0) anyEdge = unknown;
        }
        if (unknownCell >= 0) return { cell: unknownCell };
        return anyEdge >= 0 ? { edge: anyEdge } : null;
    };

    const search = (s) => {
        if (count >= limit || ++nodes > maxNodes) return;
        const choice = pick(s);
        if (!choice) {
            const result = evaluate(puzzle, Array.from(s.e, x => x === 1));
            if (!result.ok) return;
            count++;
            if (!first) first = { e: s.e.slice(), black: result.black };
            return;
        }
        for (const value of [1, 0]) {
            const next = cloneState(s);
            if (choice.cell !== undefined) next.c[choice.cell] = value;
            else next.e[choice.edge] = value;
            if (propagate(model, next)) search(next);
            if (count >= limit) return;
        }
    };

    if (propagate(model, s0)) search(s0);
    return {
        count,
        // 答え：辺ごとに 1 線・0 ×、マスごとに 1 黒・0 白（ヒントのマスは 0）
        edges: first ? Array.from(first.e) : null,
        black: first ? Array.from(first.black) : null,
        complete: nodes <= maxNodes,
        nodes
    };
}

// 理屈だけ（場合分けなし）で全部決まるか
export function solvesByLogic(puzzle) {
    const model = modelOf(puzzle);
    const s = startState(model);
    return propagate(model, s) && !s.e.includes(-1) && evaluate(puzzle, Array.from(s.e, x => x === 1)).ok;
}

// ---------- 生成 ----------

// 小さい輪から、辺を外側へ2マス押し出して広げていく（目標のマスの数になるか、押し出せなくなるまで）。輪のマスの並びを返す
// 押し出した2マスは、押し出し元のほかの輪のマスにとなり合わせない（幅1の細い輪になり、輪の通り方が1通りに決まりやすい）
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
// 細い輪を作り、輪の通らないマスをすべてヒントのマス（矢印の数字は 0）にした問題から始める。これは解が1つになりやすい
// そこから、ヒントのマスを1つずつ黒マスに変えていき（数字は黒マスに合わせて数え直す）、解が1つのままなら変えたままにする
// やさしいは、場合分けなしの理屈だけで解ける問題にする。むずかしいは、場合分けがいる問題を先に選ぶ。時計は使わず、確かめる回数と場合分けの手数で区切る
export function generate(seed, difficulty = 'normal') {
    const size = SIZES[difficulty] ?? SIZES.normal;
    const random = createRandom(seed);
    const geo = geometry(size, size);
    const cells = size * size;
    const budget = NODE_BUDGET[difficulty] ?? NODE_BUDGET.normal;
    const acceptable = (puzzle) => {
        if (difficulty === 'easy') return solvesByLogic(puzzle);
        const result = countSolutions(puzzle, 2, { maxNodes: budget });
        return result.complete && result.count === 1;
    };
    let fallback = null;
    for (let attempt = 0; attempt < 60; attempt++) {
        const loop = growLoop(size, random, geo, Math.round(cells * (0.7 + random() * 0.3)));
        const onLoop = new Uint8Array(cells);
        loop.forEach(cell => { onLoop[cell] = 1; });
        const rest = shuffle(Array.from({ length: cells }, (_, cell) => cell).filter(cell => !onLoop[cell]), random);
        if (rest.length < 3) continue;
        const isClue = new Uint8Array(cells);
        const black = new Uint8Array(cells);
        const dirs = new Array(cells).fill(0);
        rest.forEach(cell => { isClue[cell] = 1; });
        // 矢印の向き：先に、輪のマス（黒マスになりうるマス）がいちばん多く並ぶ向き
        for (const cell of rest) {
            let best = -1;
            let bestCount = -1;
            for (const d of shuffle([0, 1, 2, 3].filter(x => geo.next[cell][x] >= 0), random)) {
                let count = 0;
                for (let at = geo.next[cell][d]; at >= 0; at = geo.next[at][d]) if (!isClue[at]) count++;
                if (count > bestCount) { bestCount = count; best = d; }
            }
            dirs[cell] = best;
        }
        const build = () => {
            const clues = [];
            for (let cell = 0; cell < cells; cell++) {
                if (!isClue[cell]) continue;
                let n = 0;
                for (let at = geo.next[cell][dirs[cell]]; at >= 0; at = geo.next[at][dirs[cell]]) n += black[at];
                clues.push([cell, dirs[cell], n]);
            }
            return { width: size, height: size, clues };
        };
        if (!acceptable(build())) continue;
        for (const cell of rest) {
            if (geo.neighbors[cell].some(n => black[n])) continue;
            black[cell] = 1;
            isClue[cell] = 0;
            if (!acceptable(build())) { black[cell] = 0; isClue[cell] = 1; }
        }
        if (black.reduce((sum, x) => sum + x, 0) < 2) continue;
        const puzzle = build();
        if (difficulty !== 'hard' || !solvesByLogic(puzzle)) return puzzle;
        fallback ??= puzzle;
    }
    if (fallback) return fallback;
    throw new Error('ヤジリンの問題を作れませんでした');
}
