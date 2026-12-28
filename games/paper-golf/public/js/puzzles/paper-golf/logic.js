/**
 * ヘルゴルフの問題（DOM に触れない）
 * 問題：{ width, height, balls: [{ cell, strokes }], holes: [cell], water: [cell] }
 * 状態：{ paths: [[打ち終わったマス, ...], ...] }（玉ごとに、打つたびの止まった場所）
 * 打つ長さは、玉の数字から1ずつ減る。線は重ならず、ほかの玉と穴は通れない。池には止まれない（飛び越せる）
 */
import { createRandom, randomInt } from '../../random.js';

export const SPECS = {
    easy: { width: 5, height: 5, balls: 4, max: 4, choices: 2 },
    normal: { width: 6, height: 6, balls: 5, max: 4, choices: 2.6 },
    hard: { width: 8, height: 8, balls: 8, max: 4, choices: 2.6 }
};
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export function parse(puzzle) {
    const { width, height } = puzzle;
    const size = width * height;
    const ballAt = new Array(size).fill(-1);
    puzzle.balls.forEach((b, i) => { ballAt[b.cell] = i; });
    const hole = new Array(size).fill(false);
    puzzle.holes.forEach(c => { hole[c] = true; });
    const water = new Array(size).fill(false);
    puzzle.water.forEach(c => { water[c] = true; });
    return { width, height, size, ballAt, hole, water, balls: puzzle.balls };
}

// 玉が cell から長さ len だけ (dx, dy) へ打てるなら、通るマス（終わりを含む）。used は線と玉の通っているマス
export function stroke(info, cell, len, dx, dy, used) {
    const x0 = cell % info.width;
    const y0 = Math.floor(cell / info.width);
    const x1 = x0 + dx * len;
    const y1 = y0 + dy * len;
    if (x1 < 0 || y1 < 0 || x1 >= info.width || y1 >= info.height) return null;
    const cells = [];
    for (let k = 1; k <= len; k++) {
        const c = (y0 + dy * k) * info.width + x0 + dx * k;
        if (used[c] || info.ballAt[c] >= 0 || (info.hole[c] && k < len)) return null;
        cells.push(c);
    }
    const end = cells[len - 1];
    return info.water[end] ? null : cells;
}

// 次に打てる行き先（マス番号）
export function moves(info, ball, path, used) {
    const len = info.balls[ball].strokes - path.length;
    const at = path.length ? path[path.length - 1] : info.balls[ball].cell;
    if (len < 1 || info.hole[at]) return [];
    return DIRS.map(([dx, dy]) => stroke(info, at, len, dx, dy, used)).filter(Boolean).map(cells => cells[cells.length - 1]);
}

// 2つのマスの間（始めは含まない）
export function between(info, from, to) {
    const w = info.width;
    const dx = Math.sign((to % w) - (from % w));
    const dy = Math.sign(Math.floor(to / w) - Math.floor(from / w));
    const cells = [];
    for (let c = from; c !== to;) {
        c += dy * w + dx;
        cells.push(c);
    }
    return cells;
}

/**
 * 状態を確かめて、通っているマスを返す。決まりに合わない状態は null
 */
export function trace(info, state) {
    if (!state || !Array.isArray(state.paths) || state.paths.length !== info.balls.length) return null;
    const used = new Array(info.size).fill(false);
    for (let i = 0; i < info.balls.length; i++) {
        const path = state.paths[i];
        if (!Array.isArray(path) || path.length > info.balls[i].strokes) return null;
        for (let k = 0; k < path.length; k++) {
            if (!moves(info, i, path.slice(0, k), used).includes(path[k])) return null;
            const from = k ? path[k - 1] : info.balls[i].cell;
            for (const c of between(info, from, path[k])) used[c] = true;
        }
    }
    return used;
}

// 玉1つの、穴に入るまでの打ち方すべて（used を避ける）
function routes(info, ball, used) {
    const found = [];
    const path = [];
    const marked = [];
    const walk = () => {
        const at = path.length ? path[path.length - 1] : info.balls[ball].cell;
        const len = info.balls[ball].strokes - path.length;
        if (len < 1) return;
        for (const [dx, dy] of DIRS) {
            const cells = stroke(info, at, len, dx, dy, used);
            if (!cells) continue;
            const end = cells[cells.length - 1];
            path.push(end);
            for (const c of cells) { used[c] = true; marked.push(c); }
            if (info.hole[end]) found.push({ path: path.slice(), cells: marked.slice() });
            else walk();
            for (let i = 0; i < cells.length; i++) used[marked.pop()] = false;
            path.pop();
        }
    };
    walk();
    return found;
}

// ほかの玉の線を考えないときの、打ち方の数の合計
function routeCount(puzzle) {
    const info = parse(puzzle);
    const used = new Array(info.size).fill(false);
    return info.balls.reduce((sum, _, i) => sum + routes(info, i, used).length, 0);
}

// 解を limit まで数える。返り値：{ count, solutions: [paths] }
export function search(puzzle, limit = 2) {
    const info = parse(puzzle);
    const used = new Array(info.size).fill(false);
    const all = info.balls.map((_, i) => routes(info, i, used));
    const paths = new Array(info.balls.length).fill(null);
    const solutions = [];
    let nodes = 0;
    const solve = () => {
        if (solutions.length >= limit || nodes++ > 200000) return;
        let best = -1;
        let options = null;
        for (let i = 0; i < all.length; i++) {
            if (paths[i]) continue;
            const free = all[i].filter(r => !r.cells.some(c => used[c]));
            if (!options || free.length < options.length) { best = i; options = free; }
            if (!free.length) return;
        }
        if (best < 0) { solutions.push(paths.map(p => p.slice())); return; }
        for (const route of options) {
            paths[best] = route.path;
            for (const c of route.cells) used[c] = true;
            solve();
            for (const c of route.cells) used[c] = false;
            paths[best] = null;
        }
    };
    solve();
    // 数え切れなかったときは、解が1つとは言わない
    return { count: nodes > 200000 ? limit : solutions.length, solutions };
}

// 答えの線を先に引いてから、玉と穴を置く
function draft(random, spec) {
    const { width, height } = spec;
    const taken = new Array(width * height).fill(false);
    const balls = [];
    const holes = [];
    const paths = [];
    for (let tries = 0; balls.length < spec.balls && tries < 400; tries++) {
        const cell = randomInt(random, width * height);
        if (taken[cell]) continue;
        const strokes = spec.max - randomInt(random, spec.max - 1);
        const used = Math.max(1 + randomInt(random, strokes), 1 + randomInt(random, strokes));
        const path = [];
        const cells = [cell];
        let at = cell;
        for (let k = 0; k < used; k++) {
            const len = strokes - k;
            const options = DIRS.map(([dx, dy]) => {
                const x = at % width + dx * len;
                const y = Math.floor(at / width) + dy * len;
                if (x < 0 || y < 0 || x >= width || y >= height) return null;
                const line = Array.from({ length: len }, (_, i) => at + (dy * width + dx) * (i + 1));
                return line.some(c => taken[c] || cells.includes(c)) ? null : line;
            }).filter(Boolean);
            if (!options.length) break;
            const line = options[randomInt(random, options.length)];
            cells.push(...line);
            at = line[line.length - 1];
            path.push(at);
        }
        if (path.length !== used) continue;
        for (const c of cells) taken[c] = true;
        balls.push({ cell, strokes });
        holes.push(at);
        paths.push(path);
    }
    return balls.length === spec.balls ? { balls, holes, paths } : null;
}

const cache = new Map();
const MAX_ATTEMPTS = 5000; // ふつうは数回から数百回で決まる

export function generate(seed, difficulty) {
    const spec = SPECS[difficulty] ?? SPECS.normal;
    const key = `${seed}:${difficulty}`;
    if (cache.has(key)) return structuredClone(cache.get(key));
    const random = createRandom((seed ^ (spec.width * 0x9E3779B1)) >>> 0);
    let spare = null; // 答えが1通りの盤が作れなかったときに使う盤（必ず解ける）
    for (let attempt = 0; attempt < MAX_ATTEMPTS || !spare; attempt++) {
        const made = draft(random, spec);
        if (!made) continue;
        spare = { width: spec.width, height: spec.height, balls: made.balls, holes: [...made.holes].sort((a, b) => a - b), water: [] };
        // 打ち方がどの玉も決まりきった盤は、易しすぎるので捨てる
        if (routeCount({ ...spec, balls: made.balls, holes: made.holes, water: [] }) < spec.balls * spec.choices) continue;
        const puzzle = { width: spec.width, height: spec.height, balls: made.balls, holes: [...made.holes].sort((a, b) => a - b), water: [] };
        const stops = new Set(made.paths.flat());
        // 別の答えがあれば、そこでしか止まらないマスを池にして消す
        for (let round = 0; round < 8; round++) {
            const { count, solutions } = search(puzzle);
            if (count === 1) {
                puzzle.water.sort((a, b) => a - b);
                cache.set(key, puzzle);
                if (cache.size > 40) cache.delete(cache.keys().next().value);
                return structuredClone(puzzle);
            }
            const others = solutions.flatMap(s => s.flat()).filter(c => !stops.has(c) && !puzzle.holes.includes(c) && !puzzle.water.includes(c));
            if (!others.length) break;
            puzzle.water.push(others[randomInt(random, others.length)]);
        }
    }
    return spare;
}
