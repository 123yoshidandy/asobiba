/**
 * 「つよい」CPU の2人戦の手（4人戦と、ヒント・ほかの強さは cpu-player.js）
 * 値打ちは「相手の最短の歩数 − 自分の最短の歩数 ＋ 残りの壁の差 × 壁の値打ち」。自分の手・相手の応手・自分の次の手の3手を読み合う
 * 候補の手は、駒の動ける先と、相手の最短の道を切る壁。相手の応手は、1手先で良いものから REPLIES 個まで（枝刈りあり）
 * 3手は、4手や5手より強い（相手の手で読みを終えると、値打ちが偏る。CPU 同士の対戦で確かめた）
 * 盤は、マスごとの進める向きにして持つ（歩数を速く数える）。隠れた情報も乱数もないので、同じ局面では同じ手になる
 */

import { pawnMoves, sizeOf, xOf, yOf, isGoal, positionKey, applyAction } from './rules.js';

const DEPTH = 3;
const REPLIES = 16;
const WALL_VALUE = 1.4;
const LARGE_WALL_VALUE = 2.2; // 11×11 の盤は、壁を大事にする方が強い
const REPEAT_PENALTY = 2; // 前に出た局面へ戻る手を下げる（堂々巡りしないように）
const WIN = 1000;

// 向き：0 上・1 右・2 下・3 左
let S = 9;
let open = new Uint8Array(121);       // マスごとの、進める向き（ビット）
let steps = [-9, 1, 9, -1];
let goal = [];                        // 辺ごとの、ゴールのマスの一覧
const queue = new Int16Array(121);
const field = new Int16Array(121);    // ゴールまでの歩数

function setup(state) {
    S = sizeOf(state.h);
    steps = [-S, 1, S, -1];
    for (let c = 0; c < S * S; c++) {
        const x = c % S;
        const y = (c - x) / S;
        open[c] = (y > 0 ? 1 : 0) | (x < S - 1 ? 2 : 0) | (y < S - 1 ? 4 : 0) | (x > 0 ? 8 : 0);
    }
    goal = [0, 1, 2, 3].map(side => Array.from({ length: S }, (_, i) => [i, i * S + S - 1, (S - 1) * S + i, i * S][side]));
    const slots = S - 1;
    for (let i = 0; i < slots * slots; i++) {
        if (state.h[i]) place(i % slots, Math.floor(i / slots), 'h');
        if (state.v[i]) place(i % slots, Math.floor(i / slots), 'v');
    }
}

// 壁を置く（on = false で外す）。同じ辺をふさぐ壁は2つないので、戻すときは開くだけでよい
function place(x, y, o, on = true) {
    const a = y * S + x;
    const set = (c, bit) => { if (on) open[c] &= ~bit; else open[c] |= bit; };
    if (o === 'h') {
        set(a, 4); set(a + 1, 4); set(a + S, 1); set(a + S + 1, 1);
    } else {
        set(a, 2); set(a + S, 2); set(a + 1, 8); set(a + S + 1, 8);
    }
}

// side のゴールから広げて、field に各マスの歩数を入れる。stop のマスに届いたら、そこで止めて歩数を返す
function flood(side, stop) {
    field.fill(-1);
    let head = 0;
    let tail = 0;
    for (const c of goal[side]) { field[c] = 0; queue[tail++] = c; }
    if (field[stop] === 0) return 0;
    while (head < tail) {
        const c = queue[head++];
        const bits = open[c];
        const d = field[c] + 1;
        for (let dir = 0; dir < 4; dir++) {
            if (!(bits & (1 << dir))) continue;
            const n = c + steps[dir];
            if (field[n] >= 0) continue;
            field[n] = d;
            if (n === stop) return d;
            queue[tail++] = n;
        }
    }
    return -1;
}

const distance = (node, seat) => flood(node.sides[seat], node.pawns[seat]);

// 値打ち（seat の側から見て）
function evaluate(node, seat) {
    const other = 1 - seat;
    return distance(node, other) - distance(node, seat) + (S > 9 ? LARGE_WALL_VALUE : WALL_VALUE) * (node.walls[seat] - node.walls[other]);
}

// 手番の人の候補：駒の動ける先と、相手の最短の道を切る置ける壁。どれもなければパス
function candidates(node) {
    const { current } = node;
    const list = pawnMoves(node, current).map(cell => ({ type: 'move', cell }));
    if (node.walls[current]) {
        const slots = S - 1;
        const rival = 1 - current;
        let c = node.pawns[rival];
        distance(node, rival);
        const path = [c];
        while (field[c] > 0) {
            for (let dir = 0; dir < 4; dir++) {
                const m = c + steps[dir];
                if (open[c] & (1 << dir) && field[m] === field[c] - 1) { c = m; break; }
            }
            path.push(c);
        }
        for (let i = 1; i < path.length; i++) {
            const a = Math.min(path[i - 1], path[i]);
            const x = a % S;
            const y = (a - x) / S;
            const o = Math.abs(path[i] - path[i - 1]) === S ? 'h' : 'v';
            for (let k = 0; k < 2; k++) {
                const ax = o === 'h' ? x - k : x;
                const ay = o === 'h' ? y : y - k;
                if (ax < 0 || ay < 0 || ax >= slots || ay >= slots) continue;
                // 道は同じ辺を2度通らないが、となりの辺どうしは同じ壁になることがある
                if (list.some(w => w.type === 'wall' && w.x === ax && w.y === ay && w.o === o)) continue;
                if (legal(node, ax, ay, o)) list.push({ type: 'wall', x: ax, y: ay, o });
            }
        }
    }
    return list.length ? list : [{ type: 'pass' }];
}

function legal(node, x, y, o) {
    const slots = S - 1;
    const i = y * slots + x;
    if (node.h[i] || node.v[i]) return false;
    if (o === 'h' ? (x > 0 && node.h[i - 1]) || (x < slots - 1 && node.h[i + 1]) : (y > 0 && node.v[i - slots]) || (y < slots - 1 && node.v[i + slots])) return false;
    place(x, y, o);
    let ok = true;
    for (let q = 0; q < node.pawns.length && ok; q++) ok = distance(node, q) >= 0;
    place(x, y, o, false);
    return ok;
}

// node を手で進めて、f を呼んで、元に戻す
function after(node, action, f) {
    const seat = node.current;
    node.current = 1 - seat;
    let out;
    if (action.type === 'move') {
        const from = node.pawns[seat];
        node.pawns[seat] = action.cell;
        out = f(isGoal(node.sides[seat], action.cell, S) ? seat : -1);
        node.pawns[seat] = from;
    } else if (action.type === 'pass') {
        out = f(-1);
    } else {
        const i = action.y * (S - 1) + action.x;
        const arr = action.o === 'h' ? node.h : node.v;
        arr[i] = 1;
        node.walls[seat]--;
        place(action.x, action.y, action.o);
        out = f(-1);
        place(action.x, action.y, action.o, false);
        node.walls[seat]++;
        arr[i] = 0;
    }
    node.current = seat;
    return out;
}

// 1手先の値打ちが高い順の候補
function ordered(node) {
    const seat = node.current;
    return candidates(node)
        .map(action => ({ action, score: after(node, action, winner => (winner >= 0 ? WIN : evaluate(node, seat))) }))
        .sort((a, b) => b.score - a.score);
}

// 読み合い（枝刈りあり）。手番の人から見た値打ち
function negamax(node, depth, alpha, beta) {
    const list = ordered(node);
    if (depth === 1 || list[0].score >= WIN) return list[0].score;
    let best = -Infinity;
    for (let i = 0; i < list.length && i < REPLIES; i++) {
        const v = -after(node, list[i].action, () => negamax(node, depth - 1, -beta, -alpha));
        if (v > best) best = v;
        if (v > alpha) alpha = v;
        if (alpha >= beta) break;
    }
    return best;
}

export function chooseStrongCommand(game) {
    const state = game.state;
    const node = { pawns: state.pawns.slice(), sides: state.sides, walls: state.walls.slice(), h: state.h.slice(), v: state.v.slice(), current: state.current };
    setup(state);
    const toCommand = (a) => {
        if (a.type === 'move') return { type: 'move', x: xOf(a.cell, S), y: yOf(a.cell, S) };
        return a.type === 'wall' ? { type: 'wall', x: a.x, y: a.y, o: a.o } : { type: 'pass' };
    };
    const root = ordered(node);
    if (root[0].score >= WIN) return toCommand(root[0].action);
    let chosen = null;
    let best = -Infinity;
    for (const item of root) {
        const command = toCommand(item.action);
        const penalty = REPEAT_PENALTY * (game.positions?.[positionKey(applyAction(state, command))] ?? 0);
        const value = after(node, item.action, () => -negamax(node, DEPTH - 1, -Infinity, -(best + penalty))) - penalty;
        if (value > best) {
            best = value;
            chosen = command;
        }
    }
    return chosen;
}
