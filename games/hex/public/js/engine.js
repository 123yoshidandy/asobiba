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

// ---- 距離（ダイクストラ法。優先度つきの待ち行列は、距離*256+マスの整数の2分ヒープ） ----

const MAX_CELLS = geometry(13).cells;
const heap = new Int32Array(8192);
const distA = new Int16Array(MAX_CELLS);
const distB = new Int16Array(MAX_CELLS);
const distC = new Int16Array(MAX_CELLS);
const DISTS = [distA, distB, distC];

// p の石について、side（0 始めの辺・1 終わりの辺）から各マスまでの距離を dist に入れる
function spread(b, p, side, dist) {
    const geo = geometryOf(b);
    const q = 3 - p;
    let size = 0;
    dist.fill(INF);
    const push = (key) => {
        let i = size++;
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (heap[parent] <= key) break;
            heap[i] = heap[parent];
            i = parent;
        }
        heap[i] = key;
    };
    const pop = () => {
        const top = heap[0];
        const last = heap[--size];
        let i = 0;
        for (;;) {
            let child = 2 * i + 1;
            if (child >= size) break;
            if (child + 1 < size && heap[child + 1] < heap[child]) child++;
            if (heap[child] >= last) break;
            heap[i] = heap[child];
            i = child;
        }
        heap[i] = last;
        return top;
    };
    const relax = (sq, d) => {
        if (d < dist[sq]) {
            dist[sq] = d;
            push(d * 256 + sq);
        }
    };
    for (const e of geo.sides[p][side]) if (b[e] !== q) relax(e, b[e] === p ? 0 : STEP);
    for (const [sq, x, y] of secondOf(geo)[p][side]) {
        if (b[sq] !== q && b[x] === 0 && b[y] === 0) relax(sq, (b[sq] === p ? 0 : STEP) + BRIDGE);
    }
    while (size > 0) {
        const key = pop();
        const d = key >> 8;
        const u = key & 255;
        if (d > dist[u]) continue;
        for (const n of geo.neighbors[u]) if (b[n] !== q) relax(n, d + (b[n] === p ? 0 : STEP));
        for (const [t, x, y] of geo.bridges[u]) {
            if (b[t] !== q && b[x] === 0 && b[y] === 0) relax(t, d + (b[t] === p ? 0 : STEP) + BRIDGE);
        }
    }
}

// p が2つの辺をつなぐまでの距離（0：つながっている）
export function distance(b, p) {
    const geo = geometryOf(b);
    const q = 3 - p;
    let best = INF;
    if (geo.shape === 'triangle') {
        DISTS.forEach((dist, side) => spread(b, p, side, dist));
        for (let sq = 0; sq < geo.cells; sq++) {
            if (b[sq] === q || distA[sq] >= INF || distB[sq] >= INF || distC[sq] >= INF) continue;
            const total = distA[sq] + distB[sq] + distC[sq] - 2 * (b[sq] === p ? 0 : STEP);
            if (total < best) best = total;
        }
        return best;
    }
    spread(b, p, 0, distA);
    for (const e of geo.sides[p][1]) if (distA[e] < best) best = distA[e];
    for (const [sq, x, y] of secondOf(geo)[p][1]) {
        if (b[sq] !== q && b[x] === 0 && b[y] === 0 && distA[sq] + BRIDGE < best) best = distA[sq] + BRIDGE;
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

// me の番で、読む候補を評価の高い順に並べる。[{ sq, score }]（score：置いたあとの me から見た評価）
export function candidates(b, me, limit, { slackMe = 24, slackOpp = 12, maxMe = 14, maxOpp = 10 } = {}) {
    const opp = 3 - me;
    const set = new Set([...nearPath(b, me, slackMe, maxMe), ...nearPath(b, opp, slackOpp, maxOpp)]);
    const list = [];
    for (const sq of set) {
        b[sq] = me;
        list.push({ sq, score: evaluate(b, me) });
        b[sq] = 0;
    }
    list.sort((x, y) => y.score - x.score || x.sq - y.sq);
    return list.slice(0, limit);
}

// 深さ depth まで読む（me の番）。breadth[depth] が、その深さで読む候補の数
export function search(b, me, depth, alpha, beta, breadth, counter) {
    const list = candidates(b, me, depth === 1 ? 1 : breadth[depth] ?? 6);
    counter.nodes++;
    if (!list.length) return 0;
    if (depth === 1 || list[0].score >= WIN) return list[0].score >= WIN ? WIN + depth : list[0].score;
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
