/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(121)（0 空き／1 赤／2 青。マスの番号は rules.js と同じ）。置く・戻すを1手ずつ行う
 *
 * 評価は「最短経路の抵抗値」に近い距離の差
 * - 自分の2つの辺をつなぐのに、あと何個の石が要るかを、最短経路で数える（自分の石は 0、空きは 10、相手の石は通れない）
 * - ブリッジ（共通の隣が2つとも空いた1つ飛ばしの位置）と、辺の2段目で辺との間が2つとも空いたマスは、「ほぼつながっている」として
 *   1マスの石の費用に少しだけ足して（3）渡れる。相手は両方は塞げないので、ふつうの隣より遠くまで届く分だけ得になる
 * - 評価値 = 相手の距離 − 自分の距離（大きいほど自分が有利）。距離 0 は、もうつながって勝ち
 *
 * 探索：アルファベータ法（ネガマックス）。候補は、双方の最短経路に近いマスだけに絞り、評価の高い順に上から数個まで
 * 読む量は深さと候補の数で決まり、時間は使わない（端末の速さで手が変わらないように）
 *
 * 三角の盤では、距離は「ある1マスから3つの辺までの道の合計（そのマスは1回だけ数える）」の一番小さいもの
 */

import { RED, BLUE, geometry, geometryOf } from './rules.js';

export const WIN = 100000;
const STEP = 10;      // 空きを1つ石にする費用
const BRIDGE = 3;     // ブリッジ・辺の2段目を渡る追加の費用
const INF = 30000;

// 辺の2段目：辺のマスと隣り合うのがちょうど2つのマス。[マス, 辺のマス, 辺のマス]
const seconds = new Map();   // 盤の形 → 色ごと・辺ごとの一覧
function secondOf(geo) {
    let found = seconds.get(geo);
    if (found) return found;
    found = {};
    for (const color of [RED, BLUE]) {
        found[color] = geo.sides[color].map(side => {
            const edge = new Set(side);
            const list = [];
            for (let sq = 0; sq < geo.cells; sq++) {
                if (edge.has(sq)) continue;
                const near = geo.neighbors[sq].filter(n => edge.has(n));
                if (near.length === 2) list.push([sq, near[0], near[1]]);
            }
            return list;
        });
    }
    seconds.set(geo, found);
    return found;
}

export const toBoard = (board) => Int8Array.from(board);

// ---- 距離（重みが 0・3・10・13 だけなので、距離ごとの置き場を順に見るダイクストラ法） ----

const MAX_CELLS = geometry(13).cells;
const RING = 16;          // 置き場の数（いちばん重い 13 より大きい2のべき）
const SLOTS = 2048;       // 置き場1つの大きさ
const queue = new Int16Array(RING * SLOTS);
const queued = new Int32Array(RING);
const distA = new Int16Array(MAX_CELLS);
const distB = new Int16Array(MAX_CELLS);
const distC = new Int16Array(MAX_CELLS);
const DISTS = [distA, distB, distC];

// 盤の形ごとに、隣・ブリッジ・辺を、読みやすい形に並べ直しておく
const tables = new Map();
function tableOf(geo) {
    let found = tables.get(geo);
    if (found) return found;
    const flat = (lists) => {
        const start = new Int16Array(geo.cells + 1);
        lists.forEach((list, sq) => { start[sq + 1] = start[sq] + list.length; });
        return { start, items: Int16Array.from(lists.flat(2)) };
    };
    const near = flat(geo.neighbors);
    const bridge = flat(geo.bridges);
    const second = secondOf(geo);
    found = { nbStart: near.start, nb: near.items, brStart: bridge.start, br: bridge.items, colors: {} };
    for (const p of [RED, BLUE]) {
        // 辺の2段目は、[マス, 辺のマス, 辺のマス] を並べる
        found.colors[p] = {
            sides: geo.sides[p].map(side => Int16Array.from(side)),
            second: second[p].map(list => Int16Array.from(list.flat()))
        };
        if (geo.shape !== 'triangle') {
            // 終わりの辺：着いたマスから、辺までの残りの費用（辺のマスは 0、2段目は X・Y が空きなら BRIDGE）
            const goal = new Uint8Array(geo.cells);
            geo.sides[p][1].forEach(sq => { goal[sq] = 1; });
            const x = new Int16Array(geo.cells).fill(-1);
            const y = new Int16Array(geo.cells).fill(-1);
            for (const [sq, u, v] of second[p][1]) { x[sq] = u; y[sq] = v; }
            Object.assign(found.colors[p], { goal, goalX: x, goalY: y });
        }
    }
    tables.set(geo, found);
    return found;
}

// p の石について、side（0 始めの辺・1 終わりの辺）から各マスまでの距離を dist に入れる
// toGoal なら、終わりの辺までの距離だけを調べて返し、分かったところで打ち切る（dist は途中まで）
function spread(b, p, side, dist, toGoal = false) {
    const geo = geometryOf(b);
    const t = tableOf(geo);
    const { nbStart, nb, brStart, br } = t;
    const color = t.colors[p];
    const q = 3 - p;
    let pending = 0;
    let best = INF;
    dist.fill(INF);
    queued.fill(0);
    const edge = color.sides[side];
    for (let i = 0; i < edge.length; i++) {
        const e = edge[i];
        if (b[e] === q) continue;
        const d = b[e] === p ? 0 : STEP;
        if (d < dist[e]) { dist[e] = d; queue[d * SLOTS + queued[d]++] = e; pending++; }
    }
    const second = color.second[side];
    for (let i = 0; i < second.length; i += 3) {
        const sq = second[i];
        if (b[sq] !== q && b[second[i + 1]] === 0 && b[second[i + 2]] === 0) {
            const d = (b[sq] === p ? 0 : STEP) + BRIDGE;
            if (d < dist[sq]) { dist[sq] = d; queue[d * SLOTS + queued[d]++] = sq; pending++; }
        }
    }
    for (let d = 0; pending > 0; d++) {
        if (toGoal && d >= best) break;
        const k = d & (RING - 1);
        while (queued[k] > 0) {
            const u = queue[k * SLOTS + --queued[k]];
            pending--;
            if (dist[u] !== d) continue;
            if (toGoal) {
                if (color.goal[u] && d < best) best = d;
                const x = color.goalX[u];
                if (x >= 0 && d + BRIDGE < best && b[x] === 0 && b[color.goalY[u]] === 0) best = d + BRIDGE;
            }
            for (let i = nbStart[u], end = nbStart[u + 1]; i < end; i++) {
                const n = nb[i];
                if (b[n] === q) continue;
                const v = d + (b[n] === p ? 0 : STEP);
                if (v < dist[n]) {
                    dist[n] = v;
                    const at = v & (RING - 1);
                    queue[at * SLOTS + queued[at]++] = n;
                    pending++;
                }
            }
            for (let i = brStart[u] * 3, end = brStart[u + 1] * 3; i < end; i += 3) {
                const to = br[i];
                if (b[to] === q || b[br[i + 1]] !== 0 || b[br[i + 2]] !== 0) continue;
                const v = d + (b[to] === p ? 0 : STEP) + BRIDGE;
                if (v < dist[to]) {
                    dist[to] = v;
                    const at = v & (RING - 1);
                    queue[at * SLOTS + queued[at]++] = to;
                    pending++;
                }
            }
        }
    }
    return best;
}

// p が2つの辺をつなぐまでの距離（0：つながっている）
export function distance(b, p) {
    const geo = geometryOf(b);
    if (geo.shape !== 'triangle') return spread(b, p, 0, distA, true);
    const q = 3 - p;
    let best = INF;
    DISTS.forEach((dist, side) => spread(b, p, side, dist));
    for (let sq = 0; sq < geo.cells; sq++) {
        if (b[sq] === q || distA[sq] >= INF || distB[sq] >= INF || distC[sq] >= INF) continue;
        const total = distA[sq] + distB[sq] + distC[sq] - 2 * (b[sq] === p ? 0 : STEP);
        if (total < best) best = total;
    }
    return best;
}

// color から見た評価（color の番とは限らない静的な評価）。つながっていれば WIN、相手がつながっていれば -WIN
export function evaluate(b, color) {
    const mine = distance(b, color);
    if (mine === 0) return WIN;
    const theirs = distance(b, 3 - color);
    if (theirs === 0) return -WIN;
    return theirs - mine;
}

// p の最短経路に近い空きマス（slack 以内で、近い順に max 個まで）
function nearPath(b, p, slack, max) {
    const geo = geometryOf(b);
    const triangle = geo.shape === 'triangle';
    spread(b, p, 0, distA);
    spread(b, p, 1, distB);
    if (triangle) spread(b, p, 2, distC);
    let best = INF;
    const value = new Int32Array(geo.cells).fill(INF);
    for (let sq = 0; sq < geo.cells; sq++) {
        if (b[sq] !== 0) continue;
        value[sq] = distA[sq] + distB[sq] - STEP + (triangle ? distC[sq] - STEP : 0);
        if (value[sq] < best) best = value[sq];
    }
    const list = [];
    if (best >= INF) return list;
    for (let sq = 0; sq < geo.cells; sq++) if (b[sq] === 0 && value[sq] <= best + slack) list.push(sq);
    list.sort((x, y) => value[x] - value[y] || x - y);
    return list.slice(0, max);
}

// 双方の最短経路の近くのマス（読む候補のもと）
function nearBoth(b, me, { slackMe = 24, slackOpp = 12, maxMe = 14, maxOpp = 10 } = {}) {
    return new Set([...nearPath(b, me, slackMe, maxMe), ...nearPath(b, 3 - me, slackOpp, maxOpp)]);
}

// 読みの末端：候補の評価のいちばん高い点を返す。beta 以上が1つ出れば、それより上は読みの結果に関わらないので打ち切る
function leaf(b, me, beta, counter) {
    const set = nearBoth(b, me);
    counter.nodes++;
    let best = -Infinity;
    for (const sq of set) {
        b[sq] = me;
        const score = evaluate(b, me);
        b[sq] = 0;
        if (score > best) {
            best = score;
            if (best >= beta) break;
        }
    }
    if (!set.size) return 0;
    return best >= WIN ? WIN + 1 : best;
}

// me の番で、読む候補を評価の高い順に並べる。[{ sq, score }]（score：置いたあとの me から見た評価）
export function candidates(b, me, limit, opt) {
    const list = [];
    for (const sq of nearBoth(b, me, opt)) {
        b[sq] = me;
        list.push({ sq, score: evaluate(b, me) });
        b[sq] = 0;
    }
    list.sort((x, y) => y.score - x.score || x.sq - y.sq);
    return list.slice(0, limit);
}

// 深さ depth まで読む（me の番）。breadth[depth] が、その深さで読む候補の数
export function search(b, me, depth, alpha, beta, breadth, counter) {
    if (depth === 1) return leaf(b, me, beta, counter);
    const list = candidates(b, me, breadth[depth] ?? 6);
    counter.nodes++;
    if (!list.length) return 0;
    if (list[0].score >= WIN) return list[0].score >= WIN ? WIN + depth : list[0].score;
    let best = -Infinity;
    for (const { sq } of list) {
        b[sq] = me;
        const value = -search(b, 3 - me, depth - 1, -beta, -alpha, breadth, counter);
        b[sq] = 0;
        if (value > best) best = value;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
    }
    return best;
}

// color の番の局面を読んで、候補の手の点を出す。{ scored: [{ sq, score }], nodes }
// opt: depth（読む手数）、breadth（深さごとの候補の数。例 { 3: 12, 2: 8 }）、rootLimit（いちばん上の候補の数）
export function analyze(board, color, { depth = 1, breadth = { 3: 12, 2: 8 }, rootLimit = 12 } = {}) {
    const b = Int8Array.from(board);
    const counter = { nodes: 0 };
    const roots = candidates(b, color, Math.max(rootLimit, 1));
    const scored = roots.map(({ sq, score }) => {
        if (score >= WIN) return { sq, score: WIN + depth };
        if (depth <= 1) return { sq, score };
        b[sq] = color;
        const value = -search(b, 3 - color, depth - 1, -Infinity, Infinity, breadth, counter);
        b[sq] = 0;
        return { sq, score: value };
    });
    return { scored, nodes: counter.nodes };
}
