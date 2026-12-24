/**
 * 車の出口あけのロジック（DOM に触れない）
 *   盤   6×6。出口は、上から3段目の右はし
 *   問題 { cars: [[行, 列, 長さ, 向き(0 横・1 縦)], …] } 1台目（0番）が赤い車（横・長さ2・3段目）
 *   状態 { moves: '03a1…' } 2文字で1手（車の番号を36進で・動いた先の位置）。位置は、横の車は左の列、縦の車は上の行
 *   入力 { car, to }
 * 1手は、1台をまっすぐ何マスでも動かすこと
 */

export const SIZE = 6;
export const EXIT_ROW = 2;
export const GOAL = SIZE - 2; // 赤い車の左の列がここに来れば、出口に着いた
const MAX_CARS = 16;
const MAX_MOVES = 990; // オンラインで送れる状態の長さに収める
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

const int = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;

export function validPuzzle(puzzle) {
    const cars = puzzle?.cars;
    if (!Array.isArray(cars) || cars.length < 1 || cars.length > MAX_CARS) return false;
    const used = new Set();
    for (const car of cars) {
        if (!Array.isArray(car) || car.length !== 4) return false;
        const [r, c, len, v] = car;
        if (!int(r, 0, SIZE - 1) || !int(c, 0, SIZE - 1) || !int(len, 2, 3) || !int(v, 0, 1)) return false;
        for (let i = 0; i < len; i++) {
            const rr = r + (v ? i : 0);
            const cc = c + (v ? 0 : i);
            if (rr >= SIZE || cc >= SIZE || used.has(rr * SIZE + cc)) return false;
            used.add(rr * SIZE + cc);
        }
    }
    return cars[0][0] === EXIT_ROW && cars[0][2] === 2 && cars[0][3] === 0;
}

export const startPositions = (cars) => cars.map(([r, c, , v]) => (v ? r : c));

// 車が使うマス（位置 pos にあるとき）
export function carCells(car, pos) {
    const [r, c, len, v] = car;
    return Array.from({ length: len }, (_, i) => (v ? (pos + i) * SIZE + c : r * SIZE + pos + i));
}

function occupied(cars, positions) {
    const grid = new Uint8Array(SIZE * SIZE);
    cars.forEach((car, i) => { for (const cell of carCells(car, positions[i])) grid[cell] = i + 1; });
    return grid;
}

// 車 i が動ける位置の一覧
export function reachable(cars, positions, i, grid = occupied(cars, positions)) {
    const [r, c, len, v] = cars[i];
    const cell = (p) => (v ? p * SIZE + c : r * SIZE + p);
    const list = [];
    for (let p = positions[i] - 1; p >= 0 && !grid[cell(p)]; p--) list.push(p);
    for (let p = positions[i] + 1; p + len <= SIZE && !grid[cell(p + len - 1)]; p++) list.push(p);
    return list;
}

export const isDone = (positions) => positions[0] === GOAL;

export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle)) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length % 2 || moves.length > MAX_MOVES * 2) return null;
    const { cars } = puzzle;
    const positions = startPositions(cars);
    for (let i = 0; i < moves.length; i += 2) {
        const car = DIGITS.indexOf(moves[i]);
        const to = DIGITS.indexOf(moves[i + 1]);
        if (car < 0 || car >= cars.length || isDone(positions) || !reachable(cars, positions, car).includes(to)) return null;
        positions[car] = to;
    }
    return { positions, count: moves.length / 2 };
}

export const encodeMoves = (moves) => moves.map(([car, to]) => DIGITS[car] + DIGITS[to]).join('');

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    const { car, to } = input;
    if (!int(car, 0, puzzle.cars.length - 1) || isDone(now.positions) || now.count >= MAX_MOVES) return state;
    if (!reachable(puzzle.cars, now.positions, car).includes(to)) return state;
    return { moves: state.moves + encodeMoves([[car, to]]) };
}

// 盤を1つの数にする（車の位置は 0〜4。16台で 2^48 まで）
const keyOf = (positions) => positions.reduce((key, p) => key * 8 + p, 0);

// 盤を行き来する手を順に呼ぶ。問題づくりで何度も通るので、盤の下書きを使い回し、先の盤の数は差分で出す
function searcher(cars) {
    const grid = new Uint8Array(SIZE * SIZE);
    const info = cars.map(([r, c, len, v], i) => ({ base: v ? c : r * SIZE, step: v ? SIZE : 1, len, weight: 8 ** (cars.length - 1 - i) }));
    return (positions, key, visit) => {
        grid.fill(0);
        for (let i = 0; i < info.length; i++) {
            const { base, step, len } = info[i];
            for (let k = 0; k < len; k++) grid[base + (positions[i] + k) * step] = 1;
        }
        for (let i = 0; i < info.length; i++) {
            const { base, step, len, weight } = info[i];
            const from = positions[i];
            for (let p = from - 1; p >= 0 && !grid[base + p * step]; p--) visit(i, p, key + (p - from) * weight);
            for (let p = from + 1; p + len <= SIZE && !grid[base + (p + len - 1) * step]; p++) visit(i, p, key + (p - from) * weight);
        }
    };
}

const withMove = (positions, car, to) => {
    const next = positions.slice();
    next[car] = to;
    return next;
};

// 最短の手順（幅優先）。{ status: 'solved', moves } | { status: 'dead' } | { status: 'limit' }
export function solveFrom(cars, start, nodeLimit = 200000) {
    const search = searcher(cars);
    const nodes = [{ positions: start, key: keyOf(start), parent: -1, move: null }];
    const seen = new Set([nodes[0].key]);
    for (let head = 0; head < nodes.length; head++) {
        const { positions, key } = nodes[head];
        if (isDone(positions)) {
            const moves = [];
            for (let n = head; n > 0; n = nodes[n].parent) moves.push(nodes[n].move);
            return { status: 'solved', moves: moves.reverse() };
        }
        if (nodes.length > nodeLimit) return { status: 'limit' };
        search(positions, key, (car, to, next) => {
            if (seen.has(next)) return;
            seen.add(next);
            nodes.push({ positions: withMove(positions, car, to), key: next, parent: head, move: [car, to] });
        });
    }
    return { status: 'dead' };
}

/**
 * この車の組で行き来できる盤を全部調べ、盤ごとの最短の手数を求める（問題づくり用）
 * { positions: [...], dist: [...] }。盤が limit を超える・出口に着けないときは null
 */
export function explore(cars, limit) {
    const search = searcher(cars);
    const list = [startPositions(cars)];
    const keys = [keyOf(list[0])];
    const index = new Map([[keys[0], 0]]);
    const edges = [];
    for (let head = 0; head < list.length; head++) {
        const out = [];
        search(list[head], keys[head], (car, to, key) => {
            let at = index.get(key);
            if (at === undefined) {
                at = list.length;
                index.set(key, at);
                keys.push(key);
                list.push(withMove(list[head], car, to));
            }
            out.push(at);
        });
        edges.push(out);
        if (list.length > limit) return null;
    }
    // 出口に着いた盤すべてから、逆にたどる（どの手も戻せる）
    const dist = new Array(list.length).fill(-1);
    const queue = [];
    list.forEach((positions, i) => { if (isDone(positions)) { dist[i] = 0; queue.push(i); } });
    for (let head = 0; head < queue.length; head++) {
        for (const next of edges[queue[head]]) {
            if (dist[next] >= 0) continue;
            dist[next] = dist[queue[head]] + 1;
            queue.push(next);
        }
    }
    return queue.length ? { positions: list, dist } : null;
}

const cache = new Map();

export function nextMove(cars, positions) {
    const board = JSON.stringify(cars);
    const key = `${board}:${positions.join('')}`;
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 5000) cache.clear();
    const result = solveFrom(cars, positions);
    if (result.status !== 'solved') return null;
    const now = positions.slice();
    result.moves.forEach(([car, to], i) => {
        cache.set(`${board}:${now.join('')}`, { car, to, left: result.moves.length - i });
        now[car] = to;
    });
    return cache.get(key) ?? null;
}
