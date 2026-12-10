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

import { SIZE, CELLS, LINES, WIN_PAIRS, CENTER, rowOf, colOf, cellOf, inBoard, allowedByRestrict, capturesAt, lineThrough, centerDist } from './rules.js';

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

// 線の向きごとの、前後の隣（盤の外は -1）
const FWD = LINES.map(([dr, dc]) => Int16Array.from({ length: CELLS }, (_, sq) => (inBoard(rowOf(sq) + dr, colOf(sq) + dc) ? cellOf(rowOf(sq) + dr, colOf(sq) + dc) : -1)));
const BWD = LINES.map(([dr, dc]) => Int16Array.from({ length: CELLS }, (_, sq) => (inBoard(rowOf(sq) - dr, colOf(sq) - dc) ? cellOf(rowOf(sq) - dr, colOf(sq) - dc) : -1)));

export const toBoard = (board) => Int8Array.from(board);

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
    s += CAP[caps[color]] - CAP[caps[foe]];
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

// ---- 候補 ----

const mark = new Uint8Array(CELLS);

// 石の2マス以内の空きマス（石がなければ中央）。制限ルールで置けないマスは除く
function nearCells(b, ply, restrict) {
    mark.fill(0);
    const list = [];
    let any = false;
    for (let sq = 0; sq < CELLS; sq++) {
        if (b[sq] === 0) continue;
        any = true;
        const r = rowOf(sq);
        const c = colOf(sq);
        for (let rr = Math.max(0, r - 2); rr <= Math.min(SIZE - 1, r + 2); rr++) {
            for (let cc = Math.max(0, c - 2); cc <= Math.min(SIZE - 1, c + 2); cc++) {
                const t = cellOf(rr, cc);
                if (b[t] === 0 && !mark[t]) {
                    mark[t] = 1;
                    if (allowedByRestrict(restrict, ply, t)) list.push(t);
                }
            }
        }
    }
    if (!any) return allowedByRestrict(restrict, ply, CENTER) ? [CENTER] : [];
    if (!list.length) {
        // 近くに置けるマスがないとき（制限ルールの2手目など）：置けるマスのうち、中央に近いもの
        for (let sq = 0; sq < CELLS; sq++) if (b[sq] === 0 && allowedByRestrict(restrict, ply, sq)) list.push(sq);
        list.sort((x, y) => centerDist(x) - centerDist(y) || x - y);
        return list.slice(0, 16);
    }
    return list;
}

// color が sq に置く価値の見積り（並べ替えのための粗い点）
function quick(b, caps, sq, color) {
    const foe = 3 - color;
    let s = 0;
    for (const wi of CELL_WINDOWS[sq]) {
        const base = wi * 5;
        let m = 0;
        let o = 0;
        for (let k = 0; k < 5; k++) {
            const v = b[W[base + k]];
            if (v === color) m++;
            else if (v === foe) o++;
        }
        if (o === 0) s += T[m + 1] - T[m];
        else if (m === 0) s += BLOCK[o];
    }
    const mine = capturesAt(b, sq, color).length / 2;
    if (mine) s += capGain(caps[color], mine);
    const theirs = capturesAt(b, sq, foe).length / 2;
    if (theirs) s += capGain(caps[foe], theirs) * 0.8;
    return s;
}

// color の番の候補を、価値の大きい順に limit 個まで。[{ sq, q }]
export function candidates(b, caps, color, ply, restrict, limit) {
    const list = nearCells(b, ply, restrict).map(sq => ({ sq, q: quick(b, caps, sq, color) }));
    list.sort((x, y) => y.q - x.q || x.sq - y.sq);
    return list.length > limit ? list.slice(0, limit) : list;
}

// ---- 置く・戻す ----

// 置いて、取った石を盤から外す。{ taken, won }（won：5つ並んだか、5組取ったか）
function make(S, sq, color) {
    const taken = capturesAt(S.b, sq, color);
    S.b[sq] = color;
    const foe = 3 - color;
    for (const t of taken) S.b[t] = 0;
    S.caps[color] += taken.length / 2;
    const won = S.caps[color] >= WIN_PAIRS || lineThrough(S.b, sq, color) !== null;
    return { taken, won, foe };
}

function unmake(S, sq, color, { taken, foe }) {
    S.caps[color] -= taken.length / 2;
    for (const t of taken) S.b[t] = foe;
    S.b[sq] = 0;
}

export function search(S, color, depth, alpha, beta, breadth, counter) {
    const list = candidates(S.b, S.caps, color, S.ply, S.restrict, breadth[depth] ?? 6);
    counter.nodes++;
    if (!list.length) return 0;
    let best = -Infinity;
    for (const { sq } of list) {
        const info = make(S, sq, color);
        let value;
        if (info.won) value = WIN + depth;
        else if (depth === 1) value = -evaluate(S.b, 3 - color, S.caps, 3 - color);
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
    const S = { b: Int8Array.from(board), caps: [0, ...[1, 2].map(c => state.caps?.[c] ?? 0)], ply: state.ply ?? 0, restrict: state.restrict ?? 'none' };
    const counter = { nodes: 0 };
    const roots = candidates(S.b, S.caps, color, S.ply, S.restrict, rootLimit);
    const scored = roots.map(({ sq }) => {
        const info = make(S, sq, color);
        let score;
        if (info.won) score = WIN + depth;
        else if (depth <= 1) score = evaluate(S.b, color, S.caps, 3 - color);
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
