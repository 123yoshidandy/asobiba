/**
 * CPU の読みの部品（DOM に依存しない）
 * 盤は Int8Array(361)（0 空き／1 黒／2 白。マスの番号は rules.js と同じ）。置く・戻すを1手ずつ行う（取った石も戻す）
 *
 * 評価（color から見た点。大きいほど有利）
 * - 並び：盤の中の長さ5の「窓」（縦・横・斜め 1020 個）ごとに、片方の石だけが入っていれば、その数に応じた点（1つ 1・2つ 10・3つ 80・4つ 600）。
 *   窓の数で、両側が空いた並びは、片側が塞がれた並びより高くなる。次に自分が打つ番なら、4つ入った窓（あと1手で5つ）は勝ちとして扱う
 * - 取った組：1組 100・2組 240・3組 450・4組 800（5組は勝ち）。自分が取れる位置にある相手の組と、取られる位置にある自分の組は、取る側の番なら次の1組の分、
 *   そうでなければその3分の1だけ加減する（挟まれかけた組：端の一方が相手の石で、もう一方が空き）
 *
 * 探索：アルファベータ法（ネガマックス）。候補は、石の2マス以内の空きマスを、置いたときの得（並びを伸ばす・相手の並びを塞ぐ・取る・取られるのを防ぐ）が大きい順に、
 * 深さごとに決めた数だけ。読む量は深さと候補の数で決まり、時間は使わない（端末の速さで手が変わらないように）
 */

import { SIZE, CELLS, LINES, DIRS, WIN_PAIRS, CENTER, rowOf, colOf, cellOf, inBoard, allowedByRestrict, centerDist } from './rules.js';

export const WIN = 100000;
// 窓に自分の石が n 個（相手なし）のときの点
const T = [0, 1, 10, 80, 600, WIN];
// 相手の石が n 個の窓を、1つ塞ぐ価値（候補を並べるときだけ使う）
const BLOCK = [0, 1, 9, 70, 40000, 0];
// 取った組が n のときの点
const CAP = [0, 100, 240, 450, 800, WIN];

// ---- 窓（長さ5の並び）の表 ----

const WINDOWS = [];
for (let r = 0; r < SIZE; r++) {
    for (let c = 0; c < SIZE; c++) {
        for (const [dr, dc] of LINES) {
            if (!inBoard(r + dr * 4, c + dc * 4)) continue;
            WINDOWS.push(Array.from({ length: 5 }, (_, k) => cellOf(r + dr * k, c + dc * k)));
        }
    }
}
const NW = WINDOWS.length;
const W = Int16Array.from(WINDOWS.flat());
const CELL_WINDOWS = Array.from({ length: CELLS }, () => []);
WINDOWS.forEach((cells, wi) => cells.forEach(sq => CELL_WINDOWS[sq].push(wi)));
// 升ごとの窓（CW の CW_FROM[sq] から CW_FROM[sq + 1] の前まで）
const CW = Int16Array.from(CELL_WINDOWS.flat());
const CW_FROM = new Int16Array(CELLS + 1);
CELL_WINDOWS.forEach((list, sq) => { CW_FROM[sq + 1] = CW_FROM[sq] + list.length; });

// 窓の中身は、黒の数 + 白の数×8 の1つの数で持つ。その数ごとの点を、色ごとに先に表にする
const keyTable = (f) => [null, Int32Array.from({ length: 64 }, (_, k) => f(k & 7, k >> 3)), Int32Array.from({ length: 64 }, (_, k) => f(k >> 3, k & 7))];
const OWN = keyTable((m, o) => (o === 0 && m <= 5 ? T[m] : 0));                        // 自分の石だけの窓の点
const FOUR = keyTable((m, o) => (o === 0 && m === 4 ? 1 : 0));                           // 4つ入った窓
const GAIN = keyTable((m, o) => (o === 0 ? (m < 5 ? T[m + 1] - T[m] : 0) : m === 0 && o <= 5 ? BLOCK[o] : 0));   // 1つ置く得

// 挟みの表：升ごとに8方向の、1つ先・2つ先・3つ先（盤の外にかかる向きは入れない）
const TRIPLES = [];
const TRIPLE_FROM = new Int16Array(CELLS + 1);
for (let sq = 0; sq < CELLS; sq++) {
    for (const [dr, dc] of DIRS) {
        if (!inBoard(rowOf(sq) + dr * 3, colOf(sq) + dc * 3)) continue;
        for (let n = 1; n <= 3; n++) TRIPLES.push(cellOf(rowOf(sq) + dr * n, colOf(sq) + dc * n));
    }
    TRIPLE_FROM[sq + 1] = TRIPLES.length;
}
const TRIPLE = Int16Array.from(TRIPLES);

// 2マス以内の升（石の近くの空きマスを数えるため）
const NEIGHBORS = Array.from({ length: CELLS }, (_, sq) => {
    const list = [];
    for (let r = Math.max(0, rowOf(sq) - 2); r <= Math.min(SIZE - 1, rowOf(sq) + 2); r++) {
        for (let c = Math.max(0, colOf(sq) - 2); c <= Math.min(SIZE - 1, colOf(sq) + 2); c++) list.push(cellOf(r, c));
    }
    return Int16Array.from(list);
});

// 線の向きごとの、前後の隣（盤の外は -1）
const FWD = LINES.map(([dr, dc]) => Int16Array.from({ length: CELLS }, (_, sq) => (inBoard(rowOf(sq) + dr, colOf(sq) + dc) ? cellOf(rowOf(sq) + dr, colOf(sq) + dc) : -1)));
const BWD = LINES.map(([dr, dc]) => Int16Array.from({ length: CELLS }, (_, sq) => (inBoard(rowOf(sq) - dr, colOf(sq) - dc) ? cellOf(rowOf(sq) - dr, colOf(sq) - dc) : -1)));

const capGain = (have, add) => CAP[Math.min(WIN_PAIRS, have + add)] - CAP[have];

// ---- 評価 ----

// color から見た評価。caps[1]・caps[2]：黒・白が取った組。toMove：次に打つ色
export function evaluate(b, color, caps, toMove) {
    const foe = 3 - color;
    let s = 0;
    for (let wi = 0; wi < NW; wi++) {
        const base = wi * 5;
        let m = 0;
        let o = 0;
        for (let k = 0; k < 5; k++) {
            const v = b[W[base + k]];
            if (v === color) m++;
            else if (v === foe) o++;
        }
        if (o === 0) {
            if (m === 5) return WIN;
            if (m === 4 && toMove === color) return WIN / 2;
            s += T[m];
        } else if (m === 0) {
            if (o === 5) return -WIN;
            if (o === 4 && toMove === foe) return -WIN / 2;
            s -= T[o];
        }
    }
    return addThreats(b, color, caps, toMove, s + CAP[caps[color]] - CAP[caps[foe]]);
}

// 窓の点と取った組の点 s に、挟まれかけた組の分を足す
function addThreats(b, color, caps, toMove, s) {
    // 挟まれかけた組：端の一方が相手の石で、もう一方が空き。取る側の番なら次の1組の分、そうでなければ3分の1
    for (let sq = 0; sq < CELLS; sq++) {
        const c = b[sq];
        if (c === 0) continue;
        const attacker = 3 - c;
        for (let l = 0; l < 4; l++) {
            const n1 = FWD[l][sq];
            if (n1 < 0 || b[n1] !== c) continue;
            const p = BWD[l][sq];
            const n2 = FWD[l][n1];
            const pv = p < 0 ? -1 : b[p];
            const nv = n2 < 0 ? -1 : b[n2];
            if (pv === c || nv === c) continue;
            if (!((pv === attacker && nv === 0) || (nv === attacker && pv === 0))) continue;
            const loss = capGain(caps[attacker], 1) * (toMove === attacker ? 1 : 0.34);
            s += c === color ? -loss : loss;
        }
    }
    return s;
}

// ---- 置く・戻す ----

// 盤と、そこから差分で保つ数
// cnt：窓の中身、near：2マス以内の石の数、sum[color]：その色だけの窓の点の合計、four[color]：4つ入った窓の数
function createPosition(board, state) {
    const S = {
        b: new Int8Array(CELLS), cnt: new Uint8Array(NW), near: new Uint8Array(CELLS), stones: 0,
        sum: [0, 0, 0], four: [0, 0, 0],
        caps: [0, ...[1, 2].map(c => state.caps?.[c] ?? 0)], ply: state.ply ?? 0, restrict: state.restrict ?? 'none'
    };
    for (let sq = 0; sq < CELLS; sq++) if (board[sq]) setStone(S, sq, board[sq], 1);
    return S;
}

// sq に color の石を置く（d = 1）か、取り除く（d = -1）。置いて5つそろった窓があれば true
function setStone(S, sq, color, d) {
    const { cnt, near, sum, four } = S;
    const step = color === 1 ? d : d * 8;
    const shift = color === 1 ? 0 : 3;
    let five = false;
    S.b[sq] = d > 0 ? color : 0;
    S.stones += d;
    const around = NEIGHBORS[sq];
    for (let i = 0; i < around.length; i++) near[around[i]] += d;
    for (let i = CW_FROM[sq], end = CW_FROM[sq + 1]; i < end; i++) {
        const w = CW[i];
        const k = cnt[w];
        const n = k + step;
        cnt[w] = n;
        sum[1] += OWN[1][n] - OWN[1][k];
        sum[2] += OWN[2][n] - OWN[2][k];
        four[1] += FOUR[1][n] - FOUR[1][k];
        four[2] += FOUR[2][n] - FOUR[2][k];
        if (((n >> shift) & 7) === 5) five = true;
    }
    return five;
}

// color が sq に置くと取れる組の数
function pairsAt(b, sq, color) {
    const foe = 3 - color;
    let n = 0;
    for (let i = TRIPLE_FROM[sq], end = TRIPLE_FROM[sq + 1]; i < end; i += 3) {
        if (b[TRIPLE[i]] === foe && b[TRIPLE[i + 1]] === foe && b[TRIPLE[i + 2]] === color) n++;
    }
    return n;
}

// 置いて、取った石を盤から外す。{ taken, won }（won：5つ並んだか、5組取ったか）
function make(S, sq, color) {
    const b = S.b;
    const foe = 3 - color;
    const taken = [];
    for (let i = TRIPLE_FROM[sq], end = TRIPLE_FROM[sq + 1]; i < end; i += 3) {
        if (b[TRIPLE[i]] === foe && b[TRIPLE[i + 1]] === foe && b[TRIPLE[i + 2]] === color) taken.push(TRIPLE[i], TRIPLE[i + 1]);
    }
    const five = setStone(S, sq, color, 1);
    for (let i = 0; i < taken.length; i++) setStone(S, taken[i], foe, -1);
    S.caps[color] += taken.length / 2;
    return { taken, won: five || S.caps[color] >= WIN_PAIRS, foe };
}

function unmake(S, sq, color, { taken, foe }) {
    S.caps[color] -= taken.length / 2;
    for (let i = 0; i < taken.length; i++) setStone(S, taken[i], foe, 1);
    setStone(S, sq, color, -1);
}

// 読みの末端の評価（evaluate と同じ点。窓の分は差分で保った数を使う）
function leafScore(S, color, toMove) {
    if (S.four[toMove]) return toMove === color ? WIN / 2 : -WIN / 2;
    const foe = 3 - color;
    return addThreats(S.b, color, S.caps, toMove, S.sum[color] - S.sum[foe] + CAP[S.caps[color]] - CAP[S.caps[foe]]);
}

// ---- 候補 ----

// color が sq に置く価値の見積り（並べ替えのための粗い点）
function quick(S, sq, color) {
    const foe = 3 - color;
    const gain = GAIN[color];
    const cnt = S.cnt;
    let s = 0;
    for (let i = CW_FROM[sq], end = CW_FROM[sq + 1]; i < end; i++) s += gain[cnt[CW[i]]];
    const mine = pairsAt(S.b, sq, color);
    if (mine) s += capGain(S.caps[color], mine);
    const theirs = pairsAt(S.b, sq, foe);
    if (theirs) s += capGain(S.caps[foe], theirs) * 0.8;
    return s;
}

// out の升（点 qs）の大きい順の並びに、limit 個まで差し込む（同じ点は、先に入れた升が前）
function keep(out, qs, count, limit, sq, q) {
    let j = count;
    if (count === limit) {
        if (qs[limit - 1] >= q) return count;
        j--;
    }
    while (j > 0 && qs[j - 1] < q) {
        qs[j] = qs[j - 1];
        out[j] = out[j - 1];
        j--;
    }
    qs[j] = q;
    out[j] = sq;
    return count === limit ? count : count + 1;
}

// color の番の候補（石の2マス以内の空きマス。石がなければ中央。制限ルールで置けないマスは除く）を、価値の大きい順に limit 個まで out に入れ、数を返す
function candidates(S, color, limit, out) {
    const { b, near, ply, restrict } = S;
    const qs = [];
    let count = 0;
    if (!S.stones) {
        if (!allowedByRestrict(restrict, ply, CENTER)) return 0;
        out[0] = CENTER;
        return 1;
    }
    let any = false;
    for (let sq = 0; sq < CELLS; sq++) {
        if (!near[sq] || b[sq] || !allowedByRestrict(restrict, ply, sq)) continue;
        any = true;
        count = keep(out, qs, count, limit, sq, quick(S, sq, color));
    }
    if (any) return count;
    // 近くに置けるマスがないとき（制限ルールの2手目など）：置けるマスのうち、中央に近いもの
    const list = [];
    for (let sq = 0; sq < CELLS; sq++) if (!b[sq] && allowedByRestrict(restrict, ply, sq)) list.push(sq);
    list.sort((x, y) => centerDist(x) - centerDist(y) || x - y);
    for (const sq of list.slice(0, 16)) count = keep(out, qs, count, limit, sq, quick(S, sq, color));
    return count;
}

function search(S, color, depth, alpha, beta, breadth, counter) {
    const list = [];
    const count = candidates(S, color, breadth[depth] ?? 6, list);
    counter.nodes++;
    if (!count) return 0;
    let best = -Infinity;
    for (let i = 0; i < count; i++) {
        const sq = list[i];
        const info = make(S, sq, color);
        let value;
        if (info.won) value = WIN + depth;
        else if (depth === 1) value = -leafScore(S, 3 - color, 3 - color);
        else {
            S.ply++;
            value = -search(S, 3 - color, depth - 1, -beta, -alpha, breadth, counter);
            S.ply--;
        }
        unmake(S, sq, color, info);
        if (value > best) best = value;
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
    }
    return best;
}

// color の番の局面を読んで、候補の手の点を出す。{ scored: [{ sq, score }], nodes }
// state: { caps（[_, 黒の組, 白の組]）, ply（置いた手の数）, restrict }
// opt: depth（読む手数）、breadth（深さごとの候補の数）、rootLimit（いちばん上の候補の数）
export function analyze(board, color, state, { depth = 2, breadth = { 1: 8 }, rootLimit = 12 } = {}) {
    const S = createPosition(board, state);
    const counter = { nodes: 0 };
    const roots = [];
    roots.length = candidates(S, color, rootLimit, roots);
    const scored = roots.map((sq) => {
        const info = make(S, sq, color);
        let score;
        if (info.won) score = WIN + depth;
        else if (depth <= 1) score = leafScore(S, color, 3 - color);
        else {
            S.ply++;
            score = -search(S, 3 - color, depth - 1, -Infinity, Infinity, breadth, counter);
            S.ply--;
        }
        unmake(S, sq, color, info);
        return { sq, score };
    });
    return { scored, nodes: counter.nodes };
}
