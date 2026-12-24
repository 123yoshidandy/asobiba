/**
 * ドミノの区切りのロジック（DOM に触れない）
 * (n+1) 列 × (n+2) 行のマスに 0〜n の数字が並ぶ。隣り合う2マスの牌に区切り、すべての数字の組をちょうど1回ずつ作る
 * 問題：{ n, cells: [数字] }。答えは入れない。区切りの番号（edge）は、マスの順に「右」「下」の順
 */

import { createRandom, randomInt, shuffle } from '../../random.js';

export const SPECS = { easy: { n: 3, level: 1 }, normal: { n: 5, level: 2 }, hard: { n: 6, level: 3 } };

const cache = new Map();
export function layout(n) {
    if (!cache.has(n)) {
        const w = n + 1;
        const h = n + 2;
        const edges = [];
        const of = Array.from({ length: w * h }, () => []);
        for (let i = 0; i < w * h; i++) {
            const list = [];
            if (i % w < w - 1) list.push(i + 1);
            if (i + w < w * h) list.push(i + w);
            for (const j of list) {
                of[i].push(edges.length);
                of[j].push(edges.length);
                edges.push([i, j]);
            }
        }
        cache.set(n, { w, h, edges, of, pairs: (n + 1) * (n + 2) / 2 });
    }
    return cache.get(n);
}

export const pairId = (a, b) => (a <= b ? b * (b + 1) / 2 + a : a * (a + 1) / 2 + b);
export const pairOf = (puzzle, edge) => {
    const [i, j] = layout(puzzle.n).edges[edge];
    return pairId(puzzle.cells[i], puzzle.cells[j]);
};

// ---- 推理 ----

// 解きかけの候補。alive[edge]：まだ置ける（置いた区切りも true）
export function createBoard(puzzle) {
    const geo = layout(puzzle.n);
    const pair = geo.edges.map(([i, j]) => pairId(puzzle.cells[i], puzzle.cells[j]));
    const byPair = Array.from({ length: geo.pairs }, () => []);
    pair.forEach((p, e) => byPair[p].push(e));
    return { geo, pair, byPair, alive: geo.edges.map(() => true), used: new Array(puzzle.cells.length).fill(-1), done: new Array(geo.pairs).fill(false), placed: 0 };
}

export const remove = (board, edge) => { board.alive[edge] = false; };

export function place(board, edge) {
    const [i, j] = board.geo.edges[edge];
    for (const e of [...board.geo.of[i], ...board.geo.of[j], ...board.byPair[board.pair[edge]]]) if (e !== edge) board.alive[e] = false;
    board.alive[edge] = true;
    board.used[i] = edge;
    board.used[j] = edge;
    board.done[board.pair[edge]] = true;
    board.placed++;
}

const liveOfCell = (board, i) => board.geo.of[i].filter(e => board.alive[e]);
const liveOfPair = (board, p) => board.byPair[p].filter(e => board.alive[e]);

// edge を置くと、行き詰まるか（置けないマス・組が出るか、残りのマスが奇数の塊に分かれる）
function deadEnd(board, edge) {
    const [a, b] = board.geo.edges[edge];
    const p = board.pair[edge];
    const open = (e) => {
        if (!board.alive[e] || board.pair[e] === p) return false;
        const [i, j] = board.geo.edges[e];
        return i !== a && i !== b && j !== a && j !== b;
    };
    const cells = board.used.length;
    for (let i = 0; i < cells; i++) {
        if (i !== a && i !== b && board.used[i] < 0 && !board.geo.of[i].some(open)) return 'cell';
    }
    for (let q = 0; q < board.done.length; q++) {
        if (q !== p && !board.done[q] && !board.byPair[q].some(open)) return 'pair';
    }
    const seen = new Array(cells).fill(false);
    for (let start = 0; start < cells; start++) {
        if (seen[start] || start === a || start === b || board.used[start] >= 0) continue;
        const queue = [start];
        seen[start] = true;
        for (let k = 0; k < queue.length; k++) {
            for (const e of board.geo.of[queue[k]]) {
                if (!open(e)) continue;
                const [i, j] = board.geo.edges[e];
                const next = i === queue[k] ? j : i;
                if (!seen[next]) {
                    seen[next] = true;
                    queue.push(next);
                }
            }
        }
        if (queue.length % 2) return 'parity';
    }
    return null;
}

/**
 * 次の推理の1歩（まだ何も変えない）。level：1 は「1か所しかない」だけ、2 は牌の取り合い、3 は置くと行き詰まる場所も
 * { type: 'place', edge, rule, cell?, pair? } か { type: 'remove', edges, rule, cell?, pair?, why? } か null
 */
export function nextStep(board, level) {
    const cells = board.used.length;
    for (let i = 0; i < cells; i++) {
        if (board.used[i] >= 0) continue;
        const list = liveOfCell(board, i);
        if (list.length === 1) return { type: 'place', edge: list[0], rule: 'cell', cell: i };
    }
    for (let p = 0; p < board.done.length; p++) {
        if (board.done[p]) continue;
        const list = liveOfPair(board, p);
        if (list.length === 1) return { type: 'place', edge: list[0], rule: 'pair', pair: p };
    }
    if (level < 2) return null;
    // どちらに区切っても同じ組になるマス：その組は、ほかの場所には置けない
    for (let i = 0; i < cells; i++) {
        if (board.used[i] >= 0) continue;
        const list = liveOfCell(board, i);
        if (!list.length || list.some(e => board.pair[e] !== board.pair[list[0]])) continue;
        const others = liveOfPair(board, board.pair[list[0]]).filter(e => !list.includes(e));
        if (others.length) return { type: 'remove', edges: others, rule: 'taken', cell: i, pair: board.pair[list[0]] };
    }
    // 組の置き場所がどれも同じマスを使う：そのマスは、ほかの組には使えない
    for (let p = 0; p < board.done.length; p++) {
        if (board.done[p]) continue;
        const list = liveOfPair(board, p);
        if (!list.length) continue;
        for (const i of board.geo.edges[list[0]]) {
            if (!list.every(e => board.geo.edges[e].includes(i))) continue;
            const others = liveOfCell(board, i).filter(e => board.pair[e] !== p);
            if (others.length) return { type: 'remove', edges: others, rule: 'held', cell: i, pair: p };
        }
    }
    if (level < 3) return null;
    for (let e = 0; e < board.alive.length; e++) {
        if (!board.alive[e] || board.used[board.geo.edges[e][0]] === e) continue;
        const why = deadEnd(board, e);
        if (why) return { type: 'remove', edges: [e], rule: 'dead', why };
    }
    return null;
}

export function apply(board, step) {
    if (step.type === 'place') place(board, step.edge);
    else step.edges.forEach(e => remove(board, e));
}

// level の推理だけで進められる所まで進める
export function deduce(puzzle, level = 3) {
    const board = createBoard(puzzle);
    let top = 1;
    for (;;) {
        let step = nextStep(board, 1);
        if (!step && level >= 2) {
            step = nextStep(board, 2);
            if (step) top = Math.max(top, 2);
        }
        if (!step && level >= 3) {
            step = nextStep(board, 3);
            if (step) top = 3;
        }
        if (!step) break;
        apply(board, step);
    }
    const solved = board.placed === board.geo.pairs;
    return { solved, board, top };
}

// 総当たりで答えを数える（limit まで）
export function countSolutions(puzzle, limit = 2) {
    const geo = layout(puzzle.n);
    const pair = geo.edges.map(([i, j]) => pairId(puzzle.cells[i], puzzle.cells[j]));
    const cellUsed = new Array(puzzle.cells.length).fill(false);
    const pairUsed = new Array(geo.pairs).fill(false);
    const chosen = [];
    let count = 0;
    let solution = null;
    const options = (i) => geo.of[i].filter(e => {
        const [a, b] = geo.edges[e];
        return !cellUsed[a] && !cellUsed[b] && !pairUsed[pair[e]];
    });
    const walk = () => {
        let best = null;
        for (let i = 0; i < puzzle.cells.length; i++) {
            if (cellUsed[i]) continue;
            const list = options(i);
            if (!best || list.length < best.length) best = list;
            if (list.length < 2) break;
        }
        if (!best) {
            count++;
            solution ??= chosen.slice();
            return;
        }
        for (const e of best) {
            const [a, b] = geo.edges[e];
            cellUsed[a] = cellUsed[b] = pairUsed[pair[e]] = true;
            chosen.push(e);
            walk();
            chosen.pop();
            cellUsed[a] = cellUsed[b] = pairUsed[pair[e]] = false;
            if (count >= limit) return;
        }
    };
    walk();
    return { count, solution };
}

// ---- 作問 ----

// でたらめな区切り（左上から順に、右か下へ伸ばす）
function randomTiling(geo, random) {
    const used = new Array(geo.w * geo.h).fill(false);
    const tiles = [];
    const walk = () => {
        const i = used.indexOf(false);
        if (i < 0) return true;
        for (const e of shuffle([...geo.of[i]], random)) {
            const j = geo.edges[e][1];
            if (geo.edges[e][0] !== i || used[j]) continue;
            used[i] = used[j] = true;
            tiles.push(e);
            if (walk()) return true;
            tiles.pop();
            used[i] = used[j] = false;
        }
        return false;
    };
    walk();
    return tiles;
}

export function generate(seed, difficulty = 'normal') {
    const { n, level } = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom((seed ^ (n * 0x5bd1e995)) >>> 0);
    const geo = layout(n);
    let spare = null;
    for (let attempt = 0; attempt < 400; attempt++) {
        const tiles = randomTiling(geo, random);
        const values = [];
        for (let b = 0; b <= n; b++) for (let a = 0; a <= b; a++) values.push(random() < 0.5 ? [a, b] : [b, a]);
        shuffle(values, random);
        const cells = new Array(geo.w * geo.h).fill(0);
        tiles.forEach((e, k) => geo.edges[e].forEach((i, side) => { cells[i] = values[k][side]; }));
        let result = deduce({ n, cells }, level);
        // 行き詰まった所の牌どうしで数字を入れ替えて、解ける形に寄せる
        for (let change = 0; change < 60 && !result.solved; change++) {
            const open = tiles.filter(e => result.board.used[geo.edges[e][0]] !== e);
            if (open.length < 2) break;
            const first = open[randomInt(random, open.length)];
            const second = tiles[randomInt(random, tiles.length)];
            const before = cells.slice();
            const a = geo.edges[first];
            const b = geo.edges[second];
            const flip = first === second || random() < 0.2;
            if (flip) [cells[a[0]], cells[a[1]]] = [cells[a[1]], cells[a[0]]];
            else a.forEach((i, side) => { [cells[i], cells[b[side]]] = [cells[b[side]], cells[i]]; });
            const next = deduce({ n, cells }, level);
            if (next.board.placed >= result.board.placed) result = next;
            else before.forEach((v, i) => { cells[i] = v; });
        }
        if (!result.solved) continue;
        const puzzle = { n, cells: cells.slice() };
        // むずかしいは「置くと行き詰まる」の推理が要る問題を選ぶ（なければ、解けた問題を使う）
        if (result.top >= Math.min(level, 3) || level < 3) return puzzle;
        spare ??= puzzle;
        if (attempt > 12) return spare;
    }
    if (spare) return spare;
    return generate((seed + 7919) >>> 0, difficulty);
}
