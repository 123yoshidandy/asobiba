/**
 * 盤・線・四角・席のしるしの絵（SVG）。盤の画面・タイトルの絵・遊び方の図で、同じ描き方を使う
 * 座標は点の格子（点 (px, py) は 0〜size）。マス (r, c) は点 (c, r) と (c+1, r+1) の間
 * 六角の盤（shape: 'hex'）は、上の辺が平らな六角を敷く（辺の長さ HEX_EDGE。rules.js の格子の座標を使う）。全体は枠の中央に置く
 * 三角の盤（shape: 'triangle'）の点 (r, c) は、上から r 段目の左から c 番目。全体は四角の盤と同じ大きさの枠の中央に置く
 */

import { geometry } from './rules.js';

export const PITCH = 60;      // 点と点の間
export const MARGIN = 26;     // 盤の端から端の点まで
export const DOT_R = 5.5;
export const LINE_W = 9;
export const SEAT_COLORS = ['#e4553f', '#3f87e0', '#45ad66', '#efbd32'];
export const SEAT_NAMES = ['赤', '青', '緑', '黄'];
const NS = 'http://www.w3.org/2000/svg';

const TRI_HEIGHT = Math.sqrt(3) / 2;
export const HEX_EDGE = 48;   // 六角の盤の辺の長さ
export function boardSize(n, shape) {
    if (shape !== 'hex') return MARGIN * 2 + geometry(n, shape).side * PITCH;
    const { width, height } = geometry(n, shape);
    return MARGIN * 2 + Math.max(width / 2, height * TRI_HEIGHT) * HEX_EDGE;
}

// 六角の盤の格子の点の座標
function hexPoint(n, [x, y]) {
    const { width, height } = geometry(n, 'hex');
    const size = boardSize(n, 'hex');
    return { x: (size - width / 2 * HEX_EDGE) / 2 + x / 2 * HEX_EDGE, y: (size - height * TRI_HEIGHT * HEX_EDGE) / 2 + y * TRI_HEIGHT * HEX_EDGE };
}

// 六角のマス b の頂点。shrink は、中心へ寄せる割合
function hexCorners(n, b, shrink) {
    const cell = geometry(n, 'hex').boxInfo[b];
    const center = hexPoint(n, [cell.x, cell.y]);
    const points = cell.corners.map(p => hexPoint(n, p));
    return { center, d: `M${points.map(p => `${center.x + (p.x - center.x) * shrink} ${center.y + (p.y - center.y) * shrink}`).join('L')}Z` };
}
export const at = (v) => MARGIN + v * PITCH;   // 点の座標（盤の座標）

// 三角の盤の点 (r, c) の座標
export function triPoint(n, r, c) {
    const { side } = geometry(n, 'triangle');
    const top = MARGIN + side * PITCH * (1 - TRI_HEIGHT) / 2;
    return { x: MARGIN + (c - r / 2 + side / 2) * PITCH, y: top + r * PITCH * TRI_HEIGHT };
}

// 三角のマス b の頂点。shrink は、中心へ寄せる割合（塗りや枠を線の内側にする）
function triCorners(n, b, shrink = 1) {
    const { r, c, up } = geometry(n, 'triangle').boxInfo[b];
    const points = (up ? [[r, c], [r + 1, c], [r + 1, c + 1]] : [[r, c], [r, c + 1], [r + 1, c + 1]]).map(([pr, pc]) => triPoint(n, pr, pc));
    const center = { x: (points[0].x + points[1].x + points[2].x) / 3, y: (points[0].y + points[1].y + points[2].y) / 3 };
    return { center, d: `M${points.map(p => `${center.x + (p.x - center.x) * shrink} ${center.y + (p.y - center.y) * shrink}`).join('L')}Z` };
}

export function el(tag, attrs = {}, parent = null) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (parent) parent.appendChild(node);
    return node;
}

// 線 e の両端（盤の座標）
export function edgeEnds(n, e, shape) {
    if (shape === 'hex') {
        const line = geometry(n, shape).edgeInfo[e];
        const p = hexPoint(n, line.a);
        const q = hexPoint(n, line.b);
        return { x1: p.x, y1: p.y, x2: q.x, y2: q.y };
    }
    const { o, r, c } = geometry(n, shape).edgeInfo[e];
    if (shape === 'triangle') {
        const a = triPoint(n, r, c);
        const b = o === 'h' ? triPoint(n, r, c + 1) : triPoint(n, r + 1, o === 'l' ? c : c + 1);
        return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
    }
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
export function createBoardSvg(n, svg = null, shape = 'square') {
    const size = boardSize(n, shape);
    svg ??= el('svg');
    svg.replaceChildren();
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.classList.add('board-svg');
    el('rect', { class: 'plate', x: 0, y: 0, width: size, height: size, rx: 14 }, svg);
    const layers = {};
    for (const name of ['boxes', 'guides', 'lines', 'marks', 'hints', 'preview', 'dots']) layers[name] = el('g', { class: name }, svg);
    // 引いていない線の目印（点線）
    const g = geometry(n, shape);
    for (let e = 0; e < g.edges; e++) el('line', { class: 'guide', ...edgeEnds(n, e, shape) }, layers.guides);
    for (const point of shape === 'hex' ? g.points : []) {
        const p = hexPoint(n, point);
        el('circle', { class: 'dot', cx: p.x, cy: p.y, r: DOT_R }, layers.dots);
    }
    for (let py = 0; shape !== 'hex' && py <= g.side; py++) {
        for (let px = 0; px <= (shape === 'triangle' ? py : n); px++) {
            const p = shape === 'triangle' ? triPoint(n, py, px) : { x: at(px), y: at(py) };
            el('circle', { class: 'dot', cx: p.x, cy: p.y, r: DOT_R }, layers.dots);
        }
    }
    return { svg, layers };
}

// 引いた線
export function drawLine(parent, n, e, className = 'line', shape = 'square') {
    return el('line', { class: className, ...edgeEnds(n, e, shape) }, parent);
}

// マス b の内側の枠（取れる・直前に取ったマスの目印）
export function boxOutline(parent, n, b, shape, attrs) {
    if (shape === 'hex') return el('path', { d: hexCorners(n, b, 0.8).d, 'stroke-linejoin': 'round', ...attrs }, parent);
    if (shape === 'triangle') return el('path', { d: triCorners(n, b, 0.8).d, 'stroke-linejoin': 'round', ...attrs }, parent);
    return el('rect', { x: at(b % n) + 3, y: at(Math.floor(b / n)) + 3, width: PITCH - 6, height: PITCH - 6, rx: 9, ...attrs }, parent);
}

// 取った四角：席の色で塗り、席のしるしを置く
export function drawBox(parent, n, b, seat, className = 'box', shape = 'square') {
    if (shape === 'triangle' || shape === 'hex') {
        const { center, d } = shape === 'hex' ? hexCorners(n, b, 0.8) : triCorners(n, b, 0.76);
        const g = el('g', { class: `${className} seat${seat}` }, parent);
        el('path', { class: 'box-fill', d, 'stroke-linejoin': 'round', fill: SEAT_COLORS[seat] }, g);
        markShape(seat, center.x, center.y, shape === 'hex' ? 15 : 7, { class: 'box-mark' }, g);
        return g;
    }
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
