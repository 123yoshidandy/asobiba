/**
 * 最短手の探索（反復深化の深さ優先探索 IDA*）
 * - 下限の見積もり：目標のロボットが「壁までの間のどこでも止まれる」とした手数（ほかのロボットは数えない）。実際の手数より大きくならない
 * - 同じ配置（目標のロボットの位置と、ほかのロボットの位置の組。ほかは並べ替えて同じものとみなす）を、残りの手数とともに覚えて切る
 * - 打ち切りは時間ではなく、試した局面の数（budget）で決める。端末の速さで答えが変わらず、記録の再現と CPU が決定的になる
 * 結果：{ count, moves: [[ロボット, 向き], ...] }。見つからなければ null（解けない、または budget を使い切った）
 */

import { CELLS, DIR_BITS, DIR_DELTA, VORTEX } from './board.js';

export const MAX_DEPTH = 20;
export const DEFAULT_BUDGET = 2_500_000;
const TT_LIMIT = 1_500_000;
const CACHE_LIMIT = 200;

const prepared = new WeakMap();   // 壁の配列 → 止まる位置の表
const results = new Map();        // 局面 → { 結果, 試した局面の数 }（同じ局面を何度も解かない。サーバーでは操作のたびに局面を作り直すため）

function prepare(walls) {
    let tables = prepared.get(walls);
    if (tables) return tables;
    const stop = new Int16Array(4 * CELLS);
    for (let dir = 0; dir < 4; dir++) {
        for (let cell = 0; cell < CELLS; cell++) {
            let at = cell;
            while (!(walls[at] & DIR_BITS[dir])) at += DIR_DELTA[dir];
            stop[dir * CELLS + cell] = at;
        }
    }
    tables = { stop, sig: walls.join('.'), dist: new Map() };
    prepared.set(walls, tables);
    return tables;
}

// 調べた局面の表（開番地法）。Map より速い。中身と消すタイミングは Map のときと同じ。表は1回の探索の間だけ使う
// 1件は2語（鍵の下32ビット、鍵の残り（5台目）を上に、残りの手数 + 1 を下8ビットに）。並べて置くと、読みに行くのが1回で済む。下8ビットが 0 なら空き
function createTable() {
    let bits = 12;
    let slots, mask;
    let size = 0;
    const alloc = () => {
        slots = new Int32Array(2 << bits);
        mask = (1 << bits) - 1;
    };
    const slotOf = (low, high) => {
        let i = Math.imul(low ^ Math.imul(high, 0x27D4EB2D), 0x9E3779B1) >>> (32 - bits);
        for (;;) {
            const meta = slots[2 * i + 1];
            if (meta === 0 || (slots[2 * i] === low && meta >>> 8 === high)) return i;
            i = (i + 1) & mask;
        }
    };
    const grow = () => {
        const old = slots;
        bits += 2;
        alloc();
        for (let i = 0; i < old.length; i += 2) {
            if (old[i + 1] === 0) continue;
            const j = slotOf(old[i], old[i + 1] >>> 8);
            slots[2 * j] = old[i];
            slots[2 * j + 1] = old[i + 1];
        }
    };
    alloc();
    return {
        // 同じ局面を、残りの手数が同じか多いときに調べていれば true。そうでなければ覚える
        visit(low, high, remaining) {
            let i = slotOf(low, high);
            let meta = slots[2 * i + 1];
            if ((meta & 255) > remaining) return true;
            if (size >= TT_LIMIT) {
                slots.fill(0);
                size = 0;
                i = slotOf(low, high);
                meta = 0;
            }
            if (meta === 0) {
                slots[2 * i] = low;
                size++;
            }
            slots[2 * i + 1] = (high << 8) | (remaining + 1);
            if (size * 2 > mask) grow();
            return false;
        }
    };
}

// 目標のマスまでの、どこでも止まれるとしたときの手数（着けないマスは 255）
function distanceTo(walls, tables, target) {
    let dist = tables.dist.get(target);
    if (dist) return dist;
    dist = new Uint8Array(CELLS).fill(255);
    dist[target] = 0;
    const queue = [target];
    for (let head = 0; head < queue.length; head++) {
        const cell = queue[head];
        for (let dir = 0; dir < 4; dir++) {
            let at = cell;
            while (!(walls[at] & DIR_BITS[dir])) {
                at += DIR_DELTA[dir];
                if (dist[at] === 255) {
                    dist[at] = dist[cell] + 1;
                    queue.push(at);
                }
            }
        }
    }
    tables.dist.set(target, dist);
    return dist;
}

/**
 * walls：マスごとの壁、robots：ロボットの位置、targetId：目標の id（VORTEX ならどのロボットでも）、targetCell：目標のマス
 */
export function solve(walls, robots, targetId, targetCell, { budget = DEFAULT_BUDGET, maxDepth = MAX_DEPTH } = {}) {
    const tables = prepare(walls);
    const key = `${tables.sig}|${robots.join(',')}|${targetId}|${targetCell}|${maxDepth}`;
    // 打ち切りの数が違っても、答えが同じと分かれば使い回す（CPU が解いたあとのヒントや結果の表示で、解き直さない）
    const known = results.get(key);
    if (known && known.nodes > budget) return null;   // 答えが出る前に、この数で打ち切られる
    if (known && !known.cut) return known.result;     // 打ち切られずに終わった答え
    const { result, nodes, cut } = search(walls, tables, robots, targetId, targetCell, budget, maxDepth);
    results.set(key, { result, nodes, cut });
    if (results.size > CACHE_LIMIT) results.delete(results.keys().next().value);
    return result;
}

function search(walls, tables, robots, targetId, targetCell, budget, maxDepth) {
    const { stop } = tables;
    const dist = distanceTo(walls, tables, targetCell);
    const n = robots.length;
    const pos = Int16Array.from(robots);
    const anyRobot = targetId === VORTEX;
    const main = anyRobot ? -1 : Math.floor(targetId / 4);
    // 試す順：目標のロボットを先に
    const order = anyRobot ? [...Array(n).keys()] : [main, ...[...Array(n).keys()].filter(i => i !== main)];
    const others = new Int16Array(n);
    const tt = createTable();
    const path = [];
    let nodes = 0;

    const heuristic = () => {
        if (!anyRobot) return dist[pos[main]];
        let best = 255;
        for (let i = 0; i < n; i++) if (dist[pos[i]] < best) best = dist[pos[i]];
        return best;
    };

    // 局面の鍵：目標のロボットの位置と、ほかのロボットの位置を小さい順に（渦は全部を小さい順に）
    // 8ビットずつ詰め、32ビットに入らない分（5台目）は keyHigh に置く
    let keyLow = 0;
    let keyHigh = 0;
    const makeKey = () => {
        let m = 0;
        for (let i = 0; i < n; i++) if (i !== main) others[m++] = pos[i];
        for (let i = 1; i < m; i++) {
            const v = others[i];
            let j = i - 1;
            while (j >= 0 && others[j] > v) { others[j + 1] = others[j]; j--; }
            others[j + 1] = v;
        }
        let low = main >= 0 ? pos[main] : 0;
        let high = 0;
        for (let i = 0; i < m; i++) {
            high = ((high << 8) | (low >>> 24)) & 255;
            low = (low << 8) | others[i];
        }
        keyLow = low;
        keyHigh = high;
    };

    // ロボット r を dir に動かした先
    const moveTo = (r, dir) => {
        const from = pos[r];
        let to = stop[dir * CELLS + from];
        if (to === from) return from;
        const delta = DIR_DELTA[dir];
        // 間にほかのロボットがいれば、その手前で止まる。縦と横で分けて、割り算を減らす
        if (delta === 1 || delta === -1) {
            for (let i = 0; i < n; i++) {
                const k = (pos[i] - from) * delta;
                // 横の移動は、壁の手前までなので、ほかの行のマスは間に入らない
                if (k >= 1 && k <= (to - from) * delta) to = from + delta * (k - 1);
            }
            return to;
        }
        for (let i = 0; i < n; i++) {
            const diff = pos[i] - from;
            // 間にある（向きが同じで、止まる先より手前）ものだけ、同じ列かを確かめる
            if ((delta > 0 ? diff > 0 && diff <= to - from : diff < 0 && diff >= to - from) && diff % delta === 0) to = from + diff - delta;
        }
        return to;
    };

    const dfs = (depth, bound) => {
        if (++nodes > budget) throw BUDGET;
        const h = heuristic();
        if (h === 0) return true;
        if (depth + h > bound) return false;
        makeKey();
        const remaining = bound - depth;
        if (tt.visit(keyLow, keyHigh, remaining)) return false;
        for (let o = 0; o < order.length; o++) {
            const r = order[o];
            // 残りの手数がちょうど下限なら、目標のロボット以外を動かしても間に合わない
            if (!anyRobot && r !== main && remaining - 1 < h) continue;
            for (let dir = 0; dir < 4; dir++) {
                const from = pos[r];
                const to = moveTo(r, dir);
                if (to === from) continue;
                // 次の局面が下限で切られると分かるときは、局面を数えるだけで進まない（渦は、下限がロボット全部で決まるので進む）
                if (!anyRobot && (r === main ? dist[to] : h) > remaining - 1) {
                    if (++nodes > budget) throw BUDGET;
                    continue;
                }
                pos[r] = to;
                path.push(r * 4 + dir);
                if (dfs(depth + 1, bound)) return true;
                path.pop();
                pos[r] = from;
            }
        }
        return false;
    };

    const start = heuristic();
    if (start === 255) return { result: null, nodes, cut: false };
    try {
        for (let bound = start; bound <= maxDepth; bound++) {
            if (dfs(0, bound)) return { result: { count: path.length, moves: path.map(code => [Math.floor(code / 4), code % 4]) }, nodes, cut: false };
        }
    } catch (error) {
        if (error !== BUDGET) throw error;
        return { result: null, nodes, cut: true };
    }
    return { result: null, nodes, cut: false };
}

const BUDGET = { budget: true };
