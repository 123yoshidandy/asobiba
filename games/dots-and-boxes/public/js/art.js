/**
 * 盤・線・四角・席のしるしの絵（SVG）。盤の画面・タイトルの絵・遊び方の図で、同じ描き方を使う
 * 座標は点の格子（点 (px, py) は 0〜size）。マス (r, c) は点 (c, r) と (c+1, r+1) の間
 */

import { geometry } from './rules.js';

export const PITCH = 60;      // 点と点の間
export const MARGIN = 26;     // 盤の端から端の点まで
export const DOT_R = 5.5;
export const LINE_W = 9;
export const SEAT_COLORS = ['#e4553f', '#3f87e0', '#45ad66', '#efbd32'];
export const SEAT_NAMES = ['赤', '青', '緑', '黄'];
const NS = 'http://www.w3.org/2000/svg';

export const boardSize = (n) => MARGIN * 2 + n * PITCH;
export const at = (v) => MARGIN + v * PITCH;   // 点の座標（盤の座標）

export function el(tag, attrs = {}, parent = null) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
}

// 線 e の両端（盤の座標）
export function edgeEnds(n, e) {
    const { o, r, c } = geometry(n).edgeInfo[e];
    return o === 'h'
        ? { x1: at(c), y1: at(r), x2: at(c + 1), y2: at(r) }
        : { x1: at(c), y1: at(r), x2: at(c), y2: at(r + 1) };
}

// 線 e の真ん中（点の格子の単位。押した位置から近い線を探すのに使う）
export function edgeMid(n, e) {
    const { o, r, c } = geometry(n).edgeInfo[e];
    return o === 'h' ? { x: c + 0.5, y: r, o } : { x: c, y: r + 0.5, o };
}

// 席のしるし（色だけで区別しないための形）：赤 ● 青 ▲ 緑 ■ 黄 ◆。cx, cy を中心に、半径 r ほど
export function markShape(seat, cx, cy, r, attrs = {}, parent = null) {
    switch (seat % 4) {
        case 0: return el('circle', { cx, cy, r: r * 0.95, ...attrs }, parent);
        case 1: return el('path', { d: `M${cx} ${cy - r}L${cx + r * 1.05} ${cy + r * 0.8}L${cx - r * 1.05} ${cy + r * 0.8}Z`, ...attrs }, parent);
        case 2: return el('rect', { x: cx - r * 0.85, y: cy - r * 0.85, width: r * 1.7, height: r * 1.7, rx: r * 0.15, ...attrs }, parent);
        default: return el('path', { d: `M${cx} ${cy - r * 1.1}L${cx + r * 1.1} ${cy}L${cx} ${cy + r * 1.1}L${cx - r * 1.1} ${cy}Z`, ...attrs }, parent);
    }
}

// 画面の欄に置く、席の色としるし（HTML の文字列）
export function seatBadge(seat) {
    const svg = el('svg', { viewBox: '0 0 24 24', width: 22, height: 22, class: 'badge', 'aria-hidden': 'true' });
    markShape(seat, 12, 12, 8.5, { fill: SEAT_COLORS[seat], stroke: 'rgba(0,0,0,.55)', 'stroke-width': 2, 'stroke-linejoin': 'round' }, svg);
    return svg.outerHTML;
}

// n×n マスの盤の地を描いた SVG を返す。中身の層（boxes・guides・lines・marks・hints・preview・dots）も返す
export function createBoardSvg(n, svg = null) {
    const size = boardSize(n);
    svg ??= el('svg');
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.classList.add('board-svg');
    el('rect', { class: 'plate', x: 0, y: 0, width: size, height: size, rx: 14 }, svg);
    const layers = {};
    for (const name of ['boxes', 'guides', 'lines', 'marks', 'hints', 'preview', 'dots']) layers[name] = el('g', { class: name }, svg);
    // 引いていない線の目印（点線）
    const g = geometry(n);
    for (let e = 0; e < g.edges; e++) el('line', { class: 'guide', ...edgeEnds(n, e) }, layers.guides);
    for (let py = 0; py <= n; py++) {
        for (let px = 0; px <= n; px++) el('circle', { class: 'dot', cx: at(px), cy: at(py), r: DOT_R }, layers.dots);
    }
    return { svg, layers };
}

// 引いた線
export function drawLine(parent, n, e, className = 'line') {
    return el('line', { class: className, ...edgeEnds(n, e) }, parent);
}

// 取った四角：席の色で塗り、席のしるしを置く
export function drawBox(parent, n, b, seat, className = 'box') {
    const r = Math.floor(b / n);
    const c = b % n;
    const x = at(c);
    const y = at(r);
    const g = el('g', { class: `${className} seat${seat}` }, parent);
    el('rect', { class: 'box-fill', x: x + 6, y: y + 6, width: PITCH - 12, height: PITCH - 12, rx: 8, fill: SEAT_COLORS[seat] }, g);
    markShape(seat, x + PITCH / 2, y + PITCH / 2, 11, { class: 'box-mark' }, g);
    return g;
}

// 小さな盤の図（タイトル・遊び方）。n: マスの数、lines: 引いた線の番号 [e] か [{ e, seat }]、
// boxes: [{ b, seat }]、preview: 引こうとしている線 [{ e, ok }]、hints: 目印をつけるマス [b]、ng: ✕を出す線 [e]
export function diagram({ n = 2, lines = [], boxes = [], preview = [], hints = [], ng = [], className = '' } = {}) {
    const { svg, layers } = createBoardSvg(n);
    if (className) svg.classList.add(...className.split(' '));
    boxes.forEach(({ b, seat }) => drawBox(layers.boxes, n, b, seat));
    lines.forEach(l => drawLine(layers.lines, n, typeof l === 'number' ? l : l.e));
    hints.forEach(b => {
        el('rect', { class: 'can-take', x: at(b % n) + 3, y: at(Math.floor(b / n)) + 3, width: PITCH - 6, height: PITCH - 6, rx: 9 }, layers.hints);
    });
    preview.forEach(p => drawLine(layers.preview, n, p.e, `line preview ${p.ok === false ? 'ng' : 'ok'}`));
    ng.forEach(e => {
        const m = edgeMid(n, e);
        const x = at(m.x);
        const y = at(m.y);
        el('path', { class: 'ng-mark', d: `M${x - 8} ${y - 8}L${x + 8} ${y + 8}M${x + 8} ${y - 8}L${x - 8} ${y + 8}` }, layers.preview);
    });
    return svg;
}
