/**
 * 一筆書きのロジック。DOM に触れない
 *   問題  { width, height, edges: [[a, b]] }  点の番号は r * width + c。辺は、となり合う点（斜めを含む）を結ぶ
 *   状態  { paths: [[点, 点, …]] }            引いた順の点の並び（1本だけ）。空は、まだ始めていない
 *   入力  { type: 'path', cells: [点, …] }    線全体を入れ替える（空なら消す）
 * 解（すべての辺を1度ずつ通る道）は何通りもある。solve の count は「引けるか」（1 か 0）
 */

import { createRandom, hashSeed, randomInt } from '../../random.js';

// 難しさごとの、点の格子・線の本数の範囲・両端が決まる（奇点が2つ）こと・でたらめに引いて成功しにくい形を選ぶ候補の数
export const SPECS = {
    easy: { size: 3, min: 8, max: 11, odd: null, candidates: 4 },
    normal: { size: 4, min: 15, max: 19, odd: 2, candidates: 10 },
    hard: { size: 5, min: 26, max: 32, odd: 2, candidates: 14 }
};
const TRIALS = 40; // 成功しにくさを測る、でたらめな線の数

export const edgeKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
export const edgeSet = (puzzle) => new Set(puzzle.edges.map(([a, b]) => edgeKey(a, b)));

export function neighborsOf(puzzle) {
    const next = Array.from({ length: puzzle.width * puzzle.height }, () => []);
    for (const [a, b] of puzzle.edges) {
        next[a].push(b);
        next[b].push(a);
    }
    next.forEach(list => list.sort((x, y) => x - y));
    return next;
}

// 線の先頭から、辺があって、まだ通っていない所までを残す
export function trimPath(puzzle, cells) {
    const all = edgeSet(puzzle);
    const size = puzzle.width * puzzle.height;
    const path = [];
    const used = new Set();
    for (const cell of cells) {
        if (!Number.isInteger(cell) || cell < 0 || cell >= size) break;
        if (path.length) {
            const key = edgeKey(path[path.length - 1], cell);
            if (!all.has(key) || used.has(key)) break;
            used.add(key);
        } else if (!puzzle.edges.some(([a, b]) => a === cell || b === cell)) break;
        path.push(cell);
    }
    return path;
}

export const restEdges = (puzzle, path) => {
    const used = new Set();
    for (let i = 1; i < path.length; i++) used.add(edgeKey(path[i - 1], path[i]));
    return puzzle.edges.filter(([a, b]) => !used.has(edgeKey(a, b)));
};

// 残りの辺 rest を、点 from（null ならどこでも）から全部引けるか：辺がひとつながりで、奇点が 0 個か、from を含む 2 個
export function completable(rest, from = null) {
    if (!rest.length) return true;
    const next = new Map();
    for (const [a, b] of rest) {
        if (!next.has(a)) next.set(a, []);
        if (!next.has(b)) next.set(b, []);
        next.get(a).push(b);
        next.get(b).push(a);
    }
    if (from !== null && !next.has(from)) return false;
    const odd = [...next.keys()].filter(node => next.get(node).length % 2);
    if (odd.length > 2 || (from !== null && odd.length === 2 && !odd.includes(from))) return false;
    const seen = new Set([rest[0][0]]);
    const queue = [rest[0][0]];
    for (let head = 0; head < queue.length; head++) {
        for (const to of next.get(queue[head])) {
            if (!seen.has(to)) {
                seen.add(to);
                queue.push(to);
            }
        }
    }
    return seen.size === next.size;
}

// 始めるのによい点（奇点があればその1つ、なければいちばん番号の小さい点）
export function startNode(puzzle) {
    const next = neighborsOf(puzzle);
    const odd = next.findIndex(list => list.length % 2);
    return odd >= 0 ? odd : next.findIndex(list => list.length);
}

// 引き切れる道の上で、次に進む点（なければ null）
export function safeStep(puzzle, path) {
    const end = path[path.length - 1];
    const rest = restEdges(puzzle, path);
    for (const [a, b] of rest) {
        const to = a === end ? b : b === end ? a : null;
        if (to !== null && completable(rest.filter(([x, y]) => edgeKey(x, y) !== edgeKey(a, b)), to)) return to;
    }
    return null;
}

// 解の1つ（引けなければ null）
export function findTrail(puzzle) {
    if (!completable(puzzle.edges)) return null;
    const path = [startNode(puzzle)];
    while (path.length <= puzzle.edges.length) {
        const to = safeStep(puzzle, path);
        if (to === null) return null;
        path.push(to);
    }
    return path;
}

// 格子の上を、同じ辺を通らずに歩いた跡を図にする（歩いた跡なので、必ず一筆で引ける）
function walkFigure(random, { size, min, max, odd }) {
    const target = min + randomInt(random, max - min + 1);
    const used = new Set();
    const edges = [];
    let at = randomInt(random, size * size);
    while (edges.length < target) {
        const r = Math.floor(at / size);
        const c = at % size;
        const options = [];
        for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
                const y = r + dr;
                const x = c + dc;
                if ((!dr && !dc) || y < 0 || x < 0 || y >= size || x >= size) continue;
                const to = y * size + x;
                // 斜めは、たて・よこより少し出にくくする
                if (!used.has(edgeKey(at, to))) options.push(to, ...(dr && dc ? [] : [to]));
            }
        }
        if (!options.length) break;
        const to = options[randomInt(random, options.length)];
        used.add(edgeKey(at, to));
        edges.push(at < to ? [at, to] : [to, at]);
        at = to;
    }
    if (edges.length < min) return null;
    edges.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    const puzzle = { width: size, height: size, edges };
    const oddCount = neighborsOf(puzzle).filter(list => list.length % 2).length;
    return odd !== null && oddCount !== odd ? null : puzzle;
}

// よい始点から、でたらめに引いて引き切れる割合（低いほど難しい）
function luck(random, puzzle) {
    const next = neighborsOf(puzzle);
    const odd = next.flatMap((list, node) => (list.length % 2 ? [node] : []));
    const starts = odd.length ? odd : next.flatMap((list, node) => (list.length ? [node] : []));
    let done = 0;
    for (let i = 0; i < TRIALS; i++) {
        const used = new Set();
        let at = starts[randomInt(random, starts.length)];
        for (;;) {
            const open = next[at].filter(to => !used.has(edgeKey(at, to)));
            if (!open.length) break;
            const to = open[randomInt(random, open.length)];
            used.add(edgeKey(at, to));
            at = to;
        }
        if (used.size === puzzle.edges.length) done++;
    }
    return done / TRIALS;
}

export function generate(seed, difficulty) {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const random = createRandom(hashSeed(`one-stroke:${difficulty}:${seed}`));
    let best = null;
    let found = 0;
    // 打ち切りは、試した図の数
    for (let attempt = 0; attempt < 3000 && found < spec.candidates; attempt++) {
        const puzzle = walkFigure(random, spec);
        if (!puzzle) continue;
        found++;
        const score = luck(random, puzzle);
        if (!best || score < best.score) best = { puzzle, score };
    }
    return best.puzzle;
}
