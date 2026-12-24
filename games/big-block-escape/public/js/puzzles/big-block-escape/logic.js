/**
 * 大駒の脱出のロジック（DOM に触れない）
 *   盤   横4×縦5。出口は、下の辺の真ん中の2マス
 *   問題 { rows: ['VBBV', …] } 左上から順に読む。B 大駒（2×2）・V 縦の駒（縦2）・H 横の駒（横2）・S 小駒・. 空き
 *   状態 { moves: '3h…' } 2文字で1手（駒の番号を36進で・動いた先の左上のマスを36進で）。駒の番号は、左上から順に読んだ順
 *   入力 { piece, to }
 * 1手は、1枚の駒を、空きを通って続けて動かせるところまで動かすこと（途中で曲がってもよい）
 */

export const WIDTH = 4;
export const HEIGHT = 5;
export const GOAL = 3 * WIDTH + 1; // 大駒の左上がここに来れば、出口に着いた
const MAX_MOVES = 990; // オンラインで送れる状態の長さに収める
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

// 駒の種類：幅・高さと、盤を1つの数にするときの番号
export const SHAPES = {
    B: { w: 2, h: 2, code: 1 },
    V: { w: 1, h: 2, code: 2 },
    H: { w: 2, h: 1, code: 3 },
    S: { w: 1, h: 1, code: 4 }
};

export function cellsOf(type, anchor) {
    const { w, h } = SHAPES[type];
    const list = [];
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) list.push(anchor + r * WIDTH + c);
    return list;
}

/** 問題の行から、駒の一覧 [{ type, at }] を読む。おかしければ null（大駒はちょうど1枚） */
export function parseRows(rows) {
    if (!Array.isArray(rows) || rows.length !== HEIGHT || !rows.every(r => typeof r === 'string' && r.length === WIDTH)) return null;
    const text = rows.join('');
    const used = new Array(WIDTH * HEIGHT).fill(false);
    const pieces = [];
    for (let at = 0; at < text.length; at++) {
        const type = text[at];
        if (used[at] || type === '.') continue;
        const shape = SHAPES[type];
        if (!shape || (at % WIDTH) + shape.w > WIDTH || Math.floor(at / WIDTH) + shape.h > HEIGHT) return null;
        for (const cell of cellsOf(type, at)) {
            if (used[cell] || text[cell] !== type) return null;
            used[cell] = true;
        }
        pieces.push({ type, at });
    }
    return pieces.filter(p => p.type === 'B').length === 1 && text.includes('.') ? pieces : null;
}

export const validPuzzle = (puzzle) => Boolean(parseRows(puzzle?.rows));

// 盤は 20 マスをビットで持つ。形と位置ごとに、使うマス・盤の数への足し分・となりの位置を、先に作っておく
const POWER = Array.from({ length: WIDTH * HEIGHT }, (_, i) => 6 ** i);
const TABLE = Object.fromEntries(Object.entries(SHAPES).map(([type, { w, h, code }]) => [type, Array.from({ length: WIDTH * HEIGHT }, (_, at) => {
    const r = Math.floor(at / WIDTH);
    const c = at % WIDTH;
    if (r + h > HEIGHT || c + w > WIDTH) return null;
    let mask = 0;
    let value = 0;
    cellsOf(type, at).forEach((cell, i) => {
        mask |= 1 << cell;
        value += (i ? 5 : code) * POWER[cell];
    });
    const next = [];
    if (r > 0) next.push(at - WIDTH);
    if (r + h < HEIGHT) next.push(at + WIDTH);
    if (c > 0) next.push(at - 1);
    if (c + w < WIDTH) next.push(at + 1);
    return { mask, value, next };
})]));

const maskOf = (types, positions) => types.reduce((mask, type, i) => mask | TABLE[type][positions[i]].mask, 0);

// 駒 i が、1手で行けるマス（左上の位置）の一覧
export function reachable(types, positions, i, all = maskOf(types, positions)) {
    const table = TABLE[types[i]];
    const from = positions[i];
    const others = all & ~table[from].mask;
    const found = [from];
    let seen = 1 << from;
    for (let head = 0; head < found.length; head++) {
        for (const to of table[found[head]].next) {
            if (seen & (1 << to) || table[to].mask & others) continue;
            seen |= 1 << to;
            found.push(to);
        }
    }
    found.shift();
    return found;
}

export const isDone = (types, positions) => positions[types.indexOf('B')] === GOAL;

export function playedState(puzzle, state) {
    const pieces = parseRows(puzzle?.rows);
    if (!pieces) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length % 2 || moves.length > MAX_MOVES * 2) return null;
    const types = pieces.map(p => p.type);
    const positions = pieces.map(p => p.at);
    for (let i = 0; i < moves.length; i += 2) {
        const piece = DIGITS.indexOf(moves[i]);
        const to = DIGITS.indexOf(moves[i + 1]);
        if (piece < 0 || piece >= types.length || isDone(types, positions) || !reachable(types, positions, piece).includes(to)) return null;
        positions[piece] = to;
    }
    return { types, positions, count: moves.length / 2 };
}

export const encodeMoves = (moves) => moves.map(([piece, to]) => DIGITS[piece] + DIGITS[to]).join('');

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    const { piece, to } = input;
    if (!Number.isInteger(piece) || piece < 0 || piece >= now.types.length || isDone(now.types, now.positions) || now.count >= MAX_MOVES) return state;
    if (!reachable(now.types, now.positions, piece).includes(to)) return state;
    return { moves: state.moves + encodeMoves([[piece, to]]) };
}

// 盤を1つの数にする（同じ形の駒を入れ替えた盤は、同じ数。6^20 < 2^53）
const keyOf = (types, positions) => types.reduce((key, type, i) => key + TABLE[type][positions[i]].value, 0);

// 盤を行き来する手を順に呼ぶ（先の盤の数は、差分で出す）
function neighbors(types, positions, key, visit) {
    const all = maskOf(types, positions);
    for (let i = 0; i < types.length; i++) {
        const table = TABLE[types[i]];
        const here = table[positions[i]];
        const others = all & ~here.mask;
        // となりに1つも動けない駒は、調べない
        if (!here.next.some(to => !(table[to].mask & others))) continue;
        for (const to of reachable(types, positions, i, all)) visit(i, to, key - here.value + table[to].value);
    }
}

const withMove = (positions, piece, to) => {
    const next = positions.slice();
    next[piece] = to;
    return next;
};

// 最短の手順（幅優先）。{ status: 'solved', moves } | { status: 'dead' } | { status: 'limit' }
export function solveFrom(types, start, nodeLimit = 100000) {
    const nodes = [{ positions: start, key: keyOf(types, start), parent: -1, move: null }];
    const seen = new Set([nodes[0].key]);
    for (let head = 0; head < nodes.length; head++) {
        const { positions, key } = nodes[head];
        if (isDone(types, positions)) {
            const moves = [];
            for (let n = head; n > 0; n = nodes[n].parent) moves.push(nodes[n].move);
            return { status: 'solved', moves: moves.reverse() };
        }
        if (nodes.length > nodeLimit) return { status: 'limit' };
        neighbors(types, positions, key, (piece, to, next) => {
            if (seen.has(next)) return;
            seen.add(next);
            nodes.push({ positions: withMove(positions, piece, to), key: next, parent: head, move: [piece, to] });
        });
    }
    return { status: 'dead' };
}

/**
 * この駒の組で行き来できる盤を全部調べ、盤ごとの最短の手数を求める（問題づくり用）
 * { positions, dist }。盤が limit を超える・出口に着けないときは null
 */
export function explore(types, start, limit) {
    const list = [start];
    const keys = [keyOf(types, start)];
    const index = new Map([[keys[0], 0]]);
    const edges = [];
    for (let head = 0; head < list.length; head++) {
        const out = [];
        neighbors(types, list[head], keys[head], (piece, to, key) => {
            let at = index.get(key);
            if (at === undefined) {
                at = list.length;
                index.set(key, at);
                keys.push(key);
                list.push(withMove(list[head], piece, to));
            }
            out.push(at);
        });
        edges.push(out);
        if (list.length > limit) return null;
    }
    const dist = new Array(list.length).fill(-1);
    const queue = [];
    list.forEach((positions, i) => { if (isDone(types, positions)) { dist[i] = 0; queue.push(i); } });
    for (let head = 0; head < queue.length; head++) {
        for (const next of edges[queue[head]]) {
            if (dist[next] >= 0) continue;
            dist[next] = dist[queue[head]] + 1;
            queue.push(next);
        }
    }
    return queue.length ? { positions: list, dist } : null;
}

// 盤の並びから、問題の行を作る
export function rowsOf(types, positions) {
    const grid = new Array(WIDTH * HEIGHT).fill('.');
    types.forEach((type, i) => { for (const cell of cellsOf(type, positions[i])) grid[cell] = type; });
    return Array.from({ length: HEIGHT }, (_, r) => grid.slice(r * WIDTH, (r + 1) * WIDTH).join(''));
}

const cache = new Map();

export function nextMove(types, positions) {
    const board = types.join('');
    const key = `${board}:${positions.join(',')}`;
    if (cache.has(key)) return cache.get(key);
    if (cache.size > 5000) cache.clear();
    const result = solveFrom(types, positions);
    if (result.status !== 'solved') return null;
    const now = positions.slice();
    result.moves.forEach(([piece, to], i) => {
        cache.set(`${board}:${now.join(',')}`, { piece, to, left: result.moves.length - i });
        now[piece] = to;
    });
    return cache.get(key) ?? null;
}
