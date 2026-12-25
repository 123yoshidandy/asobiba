/**
 * 逆ヘックス（先に自分の辺をつないだ方が負け）の CPU（DOM に依存しない）
 *
 * 評価は、乱数で盤を埋める試し打ち。盤を埋めきると、つながる色はちょうど1つで、その色が負けになる
 * （先につないだ色があれば、もう一方はもうつながれないので、順番を見なくてよい）。
 * 空きマスごとに「そのマスが自分の石になった試しのうち、勝った割合」を数え、高いマスに置く。
 * 読む量は試しの数と節の数で決め、時間は使わない
 *
 * - どの強さも、ほかに打てる所があれば、自分の辺がつながるマスには置かない
 * - 終盤（つよい）：空きが少なければ、勝ち切る手を最後まで読む
 */

import { geometryOf } from './rules.js';

export const REX_LEVELS = {
    easy: { playouts: 0, noise: 0 },
    normal: { playouts: 250, noise: 0.06 },
    strong: { playouts: 16000, noise: 0, solve: 12 }
};
const SOLVE_NODES = 20000;

// 色が目指す辺を、マスごとのビットにする
const sideCache = new Map();
function sidesOf(geo, color) {
    const key = `${geo.shape}:${geo.size}:${color}`;
    let found = sideCache.get(key);
    if (!found) {
        const mask = new Uint8Array(geo.cells);
        geo.sides[color].forEach((side, i) => side.forEach(sq => { mask[sq] |= 1 << i; }));
        found = { mask, start: geo.sides[color][0], full: (1 << geo.sides[color].length) - 1 };
        sideCache.set(key, found);
    }
    return found;
}

const seen = new Uint8Array(200);
const stack = new Int16Array(200);

// color の石が、目指す辺をすべてつないでいるか
export function connected(b, geo, color) {
    const { mask, start, full } = sidesOf(geo, color);
    seen.fill(0);
    for (const first of start) {
        if (seen[first] || b[first] !== color) continue;
        let got = 0;
        let top = 0;
        stack[top++] = first;
        seen[first] = 1;
        while (top) {
            const sq = stack[--top];
            got |= mask[sq];
            if (got === full) return true;
            for (const n of geo.neighbors[sq]) {
                if (!seen[n] && b[n] === color) {
                    seen[n] = 1;
                    stack[top++] = n;
                }
            }
        }
    }
    return false;
}

const emptiesOf = (b) => {
    const list = [];
    for (let sq = 0; sq < b.length; sq++) if (!b[sq]) list.push(sq);
    return list;
};

// color が置いても、自分の辺がつながらない空きマス
export function safeMoves(board, color) {
    const geo = geometryOf(board);
    const b = Uint8Array.from(board);
    return emptiesOf(b).filter(sq => {
        b[sq] = color;
        const bad = connected(b, geo, color);
        b[sq] = 0;
        return !bad;
    });
}

// color の番の盤を playouts 回埋めて、空きマスごとの「自分の石になった試しで勝った割合」を返す
export function rates(board, color, playouts, random) {
    const geo = geometryOf(board);
    const b = Uint8Array.from(board);
    const empties = emptiesOf(b);
    const count = empties.length;
    const mine = Math.ceil(count / 2);
    const order = Int16Array.from(empties);
    const tried = new Int32Array(geo.cells);
    const won = new Int32Array(geo.cells);
    let seed = Math.floor(random() * 0xffffffff) || 1;
    for (let n = 0; n < playouts; n++) {
        // 空きのうち半分を、自分の石にする
        for (let i = 0; i < mine; i++) {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            const j = i + ((seed >>> 0) % (count - i));
            const t = order[i]; order[i] = order[j]; order[j] = t;
            b[order[i]] = color;
        }
        for (let i = mine; i < count; i++) b[order[i]] = 3 - color;
        const win = connected(b, geo, color) ? 0 : 1;
        for (let i = 0; i < mine; i++) {
            tried[order[i]]++;
            won[order[i]] += win;
        }
    }
    const value = new Float64Array(geo.cells);
    for (const sq of empties) value[sq] = tried[sq] ? won[sq] / tried[sq] : 0;
    return value;
}

// color の番で、勝ち切れる手（読み切れなければ null）
function solve(b, geo, color, counter) {
    for (let sq = 0; sq < geo.cells; sq++) {
        if (b[sq]) continue;
        if (++counter.nodes > SOLVE_NODES) return null;
        b[sq] = color;
        const win = !connected(b, geo, color) && solve(b, geo, 3 - color, counter) === -1;
        b[sq] = 0;
        if (counter.nodes > SOLVE_NODES) return null;
        if (win) return sq;
    }
    return -1;
}

export function chooseRexMove(board, color, level, random) {
    const opt = REX_LEVELS[level] ?? REX_LEVELS.normal;
    const geo = geometryOf(board);
    const safe = safeMoves(board, color);
    // どこに置いてもつながる（負け）
    if (!safe.length) return emptiesOf(board)[0] ?? null;
    if (!opt.playouts) return safe[Math.floor(random() * safe.length)];
    if (opt.solve && emptiesOf(board).length <= opt.solve) {
        const sq = solve(Uint8Array.from(board), geo, color, { nodes: 0 });
        if (sq !== null && sq >= 0) return sq;
    }
    const value = rates(board, color, opt.playouts, random);
    let best = safe[0];
    let bestValue = -Infinity;
    for (const sq of safe) {
        const v = value[sq] + random() * opt.noise;
        if (v > bestValue) {
            bestValue = v;
            best = sq;
        }
    }
    return best;
}

// 空の盤で、赤の1手目のマスを良い順に並べる（スワップの判断と、スワップありの先手の1手目に使う）
export function openingOrder(board, random) {
    const empty = board.map(() => 0);
    const value = rates(empty, 1, REX_LEVELS.strong.playouts, random);
    return empty.map((_, sq) => sq).sort((x, y) => value[y] - value[x] || x - y);
}
