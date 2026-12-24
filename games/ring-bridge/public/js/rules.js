/**
 * 輪と橋の盤と手の決まり（DOM に触れない）
 * 盤は六角形。一辺 5 か 6。マスは軸座標 (q, r) で、頂点が左右を向く六角形（平らな辺が上）を並べる
 * 勝ちは3つ：輪（1マス以上を囲む）・橋（角を2つつなぐ）・三又（辺を3つつなぐ。角は辺に数えない）
 */

export const BOARD_CHOICES = ['5', '6'];
export const SWAP_CHOICES = ['off', 'on'];
export const COLOR_NAMES = ['', '黒', '白'];
export const COMMAND_FIELDS = { place: ['at'], swap: [] };
export const REASON_TEXT = { ring: '輪ができた', bridge: '角を2つつないだ', fork: '辺を3つつないだ', full: '盤が埋まった' };

// となり合う向き。この順に一周する（輪の判定で、順番を使う）
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

function buildGeometry(size) {
    const n = size - 1;
    const coords = [];
    for (let q = -n; q <= n; q++) {
        for (let r = Math.max(-n, -n - q); r <= Math.min(n, n - q); r++) coords.push([q, r]);
    }
    const index = new Map(coords.map(([q, r], i) => [`${q},${r}`, i]));
    const around = coords.map(([q, r]) => DIRS.map(([dq, dr]) => index.get(`${q + dq},${r + dr}`) ?? -1));
    const near = around.map(list => list.filter(i => i >= 0));
    const corner = new Array(coords.length).fill(0);
    const edge = new Array(coords.length).fill(0);
    let corners = 0;
    coords.forEach(([q, r], i) => {
        const s = -q - r;
        const on = [q === n, q === -n, r === n, r === -n, s === n, s === -n];
        const count = on.filter(Boolean).length;
        if (count >= 2) corner[i] = 1 << corners++;
        else if (count === 1) edge[i] = 1 << on.indexOf(true);
    });
    return { size, count: coords.length, coords, around, near, corner, edge, border: near.map(list => list.length < 6) };
}

const cache = new Map();
export function geometry(size) {
    const key = Number(size) === 6 ? 6 : 5;
    if (!cache.has(key)) cache.set(key, buildGeometry(key));
    return cache.get(key);
}

export function cellName(size, at) {
    const geo = geometry(size);
    const [q, r] = geo.coords[at];
    const n = geo.size - 1;
    return `${String.fromCharCode(97 + q + n)}${r - Math.max(-n, -n - q) + 1}`;
}

export const bits = (mask) => {
    let count = 0;
    for (let m = mask; m; m &= m - 1) count++;
    return count;
};

export function createState(board = BOARD_CHOICES[0], swap = SWAP_CHOICES[0]) {
    const size = board === '6' ? 6 : 5;
    return { size, cells: new Array(geometry(size).count).fill(0), turn: 1, plies: 0, canSwap: swap === 'on', swapped: false, over: false, winner: null, reason: null, win: [] };
}

// at を含む同じ色のつながり。parent は at へ戻る道
function groupFrom(geo, cells, at) {
    const parent = new Map([[at, -1]]);
    const order = [at];
    for (let i = 0; i < order.length; i++) {
        for (const next of geo.near[order[i]]) {
            if (cells[next] !== cells[at] || parent.has(next)) continue;
            parent.set(next, order[i]);
            order.push(next);
        }
    }
    return { parent, order };
}

// つながりの中に、何かを囲む輪があるか。輪を作る石の一覧（なければ null）
function ringOf(geo, cells, at) {
    const color = cells[at];
    // 相手の石か空きが囲まれている：盤の端から、その色以外をたどって届かないマスがある
    const reached = new Array(geo.count).fill(false);
    const queue = [];
    for (let i = 0; i < geo.count; i++) {
        if (geo.border[i] && cells[i] !== color) {
            reached[i] = true;
            queue.push(i);
        }
    }
    for (let i = 0; i < queue.length; i++) {
        for (const next of geo.near[queue[i]]) {
            if (!reached[next] && cells[next] !== color) {
                reached[next] = true;
                queue.push(next);
            }
        }
    }
    const inside = [];
    for (let i = 0; i < geo.count; i++) if (cells[i] !== color && !reached[i]) inside.push(i);
    if (inside.length) return [...new Set(inside.flatMap(i => geo.near[i].filter(n => cells[n] === color)))];
    // 自分の石だけを囲む：まわり6個がすべて自分の石の石がある
    for (const x of [at, ...geo.near[at]]) {
        if (cells[x] === color && !geo.border[x] && geo.near[x].every(n => cells[n] === color)) return [...geo.near[x]];
    }
    return null;
}

// at に置いた石で勝ったか。{ reason, line: 勝ちの形の石 } か null
export function winAt(size, cells, at) {
    const geo = geometry(size);
    const { parent, order } = groupFrom(geo, cells, at);
    const pathTo = (cell) => {
        const path = [];
        for (let i = cell; i >= 0; i = parent.get(i)) path.push(i);
        return path;
    };
    const ring = ringOf(geo, cells, at);
    if (ring) return { reason: 'ring', line: ring };
    const corners = order.filter(i => geo.corner[i]);
    if (corners.length >= 2) return { reason: 'bridge', line: [...new Set(corners.slice(0, 2).flatMap(pathTo))] };
    const edges = new Map();
    for (const i of order) if (geo.edge[i] && !edges.has(geo.edge[i])) edges.set(geo.edge[i], i);
    if (edges.size >= 3) return { reason: 'fork', line: [...new Set([...edges.values()].slice(0, 3).flatMap(pathTo))] };
    return null;
}

export function commandError(state, command) {
    if (state.over) return 'ゲームは終わっています';
    if (command.type === 'swap') return state.canSwap && state.plies === 1 && !state.swapped ? null : '今は交換できません';
    if (!Number.isInteger(command.at) || command.at < 0 || command.at >= state.cells.length) return '盤の外には置けません';
    return state.cells[command.at] === 0 ? null : 'そのマスには石があります';
}

export function legalCommands(state) {
    if (state.over) return [];
    const list = [];
    state.cells.forEach((c, at) => { if (c === 0) list.push({ type: 'place', at }); });
    if (state.canSwap && state.plies === 1 && !state.swapped) list.push({ type: 'swap' });
    return list;
}

// 合法な手を当てた新しい状態
export function step(state, command) {
    const next = { ...state, cells: state.cells.slice(), win: [] };
    // 交換：石はそのままで、持ち主が入れ替わる（手番の色は変わらない。席の入れ替えは game.js）
    if (command.type === 'swap') {
        next.swapped = true;
        return next;
    }
    next.cells[command.at] = state.turn;
    next.plies = state.plies + 1;
    const won = winAt(state.size, next.cells, command.at);
    if (won) {
        next.over = true;
        next.winner = state.turn;
        next.reason = won.reason;
        next.win = won.line;
    } else if (!next.cells.includes(0)) {
        next.over = true;
        next.reason = 'full';
    } else next.turn = 3 - state.turn;
    return next;
}

export function describe(state, command) {
    return command.type === 'swap' ? '色を交換' : `${cellName(state.size, command.at)}に置いた`;
}
