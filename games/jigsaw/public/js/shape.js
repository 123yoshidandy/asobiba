/**
 * ピースの切り口。DOM に触れない
 *
 * 絵（400×300）を cols × rows に分け、隣どうしのピースの境（辺）に、でこぼこの切り口を付ける
 * 辺は、シードから作る（同じシードなら、同じ形）。1つの辺を、両側のピースが逆向きになぞるので、必ず噛み合う
 *   hEdges[r][c]：行 r の上の辺（r = 0 と r = rows は盤の縁なので null）。左から右へ
 *   vEdges[r][c]：列 c の左の辺（c = 0 と c = cols は盤の縁なので null）。上から下へ
 * 辺の dir は、でっぱりが向く側（+1：下・右、-1：上・左）
 */

import { createRandom } from './random.js';

export const PIC_W = 400;
export const PIC_H = 300;
// ピースの外にはみ出るでっぱりの大きさ（ピースの長い方の1辺に対する割合）。ピースの絵を描く枠の余白に使う
export const PAD = 0.34;

// 1つの辺の形。値は乱数だけで決める
function makeEdge(rand) {
    const dir = rand() < 0.5 ? -1 : 1;
    const c = 0.5 + (rand() - 0.5) * 0.12;
    const d = 0.23 + rand() * 0.05;
    const neck = 0.062 + rand() * 0.02;
    const wob = [0, 1, 2, 3].map(() => (rand() - 0.5) * 0.04);
    return { dir, c, d, neck, wob };
}

// 辺を、(t, h) の座標（t：辺に沿って 0〜1、h：辺に垂直。単位は辺の長さ）の3次ベジェの列にする。各要素は [c1, c2, 終点]
function curveOf({ dir: s, c, d, neck: n, wob: [w1, w2, w3, w4] }) {
    const bw = n + 0.075;
    const L = c - n;
    const R = c + n;
    return [
        [[L * 0.35, w1], [L * 0.7, w2], [L, 0]],
        [[L - 0.01, s * 0.4 * d], [c - bw - 0.03, s * 0.45 * d], [c - bw, s * 0.75 * d]],
        [[c - bw + 0.03, s * 1.02 * d], [c - 0.05, s * 1.06 * d], [c, s * d]],
        [[c + 0.05, s * 1.06 * d], [c + bw - 0.03, s * 1.02 * d], [c + bw, s * 0.75 * d]],
        [[c + bw + 0.03, s * 0.45 * d], [R + 0.01, s * 0.4 * d], [R, 0]],
        [[R + (1 - R) * 0.3, w3], [R + (1 - R) * 0.7, w4], [1, 0]]
    ];
}

// 切り口を作る。返り値：{ cols, rows, cw, ch（ピースの横・縦の長さ。24・96 ピースは縦が少し長い）, cell（長い方）, hEdges, vEdges }
// 辺は curve を持つ。縁は null
export function createCut({ seed, cols, rows }) {
    const rand = createRandom(seed);
    const hEdges = Array.from({ length: rows + 1 }, (_, r) => Array.from({ length: cols }, () => (r === 0 || r === rows ? null : makeEdge(rand))));
    const vEdges = Array.from({ length: rows }, () => Array.from({ length: cols + 1 }, (_, c) => (c === 0 || c === cols ? null : makeEdge(rand))));
    for (const row of hEdges) row.forEach((edge, i) => { if (edge) row[i] = { ...edge, curve: curveOf(edge) }; });
    for (const row of vEdges) row.forEach((edge, i) => { if (edge) row[i] = { ...edge, curve: curveOf(edge) }; });
    const cw = PIC_W / cols;
    const ch = PIC_H / rows;
    return { cols, rows, cw, ch, cell: Math.max(cw, ch), hEdges, vEdges };
}

const f = (n) => Math.round(n * 100) / 100;

// 辺の点を、絵の座標へ移す。vertical なら (t, h) → (x + h, y + t)、水平なら (x + t, y + h)（長さは、辺の長さを 1 とする）
function place(cut, x, y, vertical) {
    const { cw, ch } = cut;
    return ([t, h]) => (vertical ? [x + h * ch, y + t * ch] : [x + t * cw, y + h * cw]);
}

// 辺の、始点と、3次ベジェの列（絵の座標）。edge が null（縁）なら、まっすぐ
function edgeSegments(cut, edge, x, y, vertical) {
    const to = place(cut, x, y, vertical);
    const start = to([0, 0]);
    // 縁はまっすぐ（辺の形と同じ6本に分けておく）
    if (!edge) return { start, segs: Array.from({ length: 6 }, (_, i) => [to([(i + 1 / 3) / 6, 0]), to([(i + 2 / 3) / 6, 0]), to([(i + 1) / 6, 0])]) };
    return { start, segs: edge.curve.map(seg => seg.map(to)) };
}

// 向きを逆にする
function reverse({ start, segs }) {
    const points = [start, ...segs.map(seg => seg[2])];
    return {
        start: points[points.length - 1],
        segs: segs.map((_, i) => {
            const k = segs.length - 1 - i;
            return [segs[k][1], segs[k][0], points[k]];
        })
    };
}

const pathOf = ({ start, segs }, move = true) =>
    `${move ? `M${f(start[0])} ${f(start[1])}` : ''}${segs.map(seg => `C${seg.map(p => `${f(p[0])} ${f(p[1])}`).join(' ')}`).join('')}`;

// 水平の辺 hEdges[r][c]・垂直の辺 vEdges[r][c] の、向きどおり（左→右・上→下）の道筋
export const hEdgePath = (cut, r, c) => pathOf(edgeSegments(cut, cut.hEdges[r][c], c * cut.cw, r * cut.ch, false));
export const vEdgePath = (cut, r, c) => pathOf(edgeSegments(cut, cut.vEdges[r][c], c * cut.cw, r * cut.ch, true));

/**
 * ピース（行 r・列 c）の輪郭。上→右→下→左の順に、時計まわりで閉じる
 */
export function piecePath(cut, r, c) {
    const { cw, ch } = cut;
    const top = edgeSegments(cut, cut.hEdges[r][c], c * cw, r * ch, false);
    const right = edgeSegments(cut, cut.vEdges[r][c + 1], (c + 1) * cw, r * ch, true);
    const bottom = reverse(edgeSegments(cut, cut.hEdges[r + 1][c], c * cw, (r + 1) * ch, false));
    const left = reverse(edgeSegments(cut, cut.vEdges[r][c], c * cw, r * ch, true));
    return `${pathOf(top)}${pathOf(right, false)}${pathOf(bottom, false)}${pathOf(left, false)}Z`;
}

// ピースの絵を描く枠（絵の座標）：でっぱりを含む
export function pieceBox(cut, r, c) {
    const pad = cut.cell * PAD;
    return { x: c * cut.cw - pad, y: r * cut.ch - pad, w: cut.cw + 2 * pad, h: cut.ch + 2 * pad };
}
