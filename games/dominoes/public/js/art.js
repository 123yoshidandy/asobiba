/**
 * 牌の絵（自作の SVG と HTML）
 * 牌は、横長（100×50）と縦長（50×100）の SVG。目の数は点で描き、目ごとに色を変える（0 は空白）
 */

import { pipsOf, isDouble } from './game.js';

// 1つの目（50×50 の枠の中）の点の位置
const PIP_AT = {
    0: [],
    1: [[25, 25]],
    2: [[14, 14], [36, 36]],
    3: [[13, 13], [25, 25], [37, 37]],
    4: [[14, 14], [36, 14], [14, 36], [36, 36]],
    5: [[14, 14], [36, 14], [25, 25], [14, 36], [36, 36]],
    6: [[14, 11], [36, 11], [14, 25], [36, 25], [14, 39], [36, 39]]
};
// 目ごとの点の色（数えやすいように）
export const PIP_COLORS = ['#1c2a24', '#c93a3a', '#2f6fb8', '#2e8b57', '#d28a14', '#7b4bc0', '#1c2a24'];

const halfHtml = (pip, x, y) => PIP_AT[pip]
    .map(([cx, cy]) => `<circle cx="${x + cx}" cy="${y + cy}" r="4.6" fill="${PIP_COLORS[pip]}"/>`).join('');

// 牌の SVG。a・b は2つの目。vertical なら縦長で、a が上、b が下
export function tileSvg(a, b, { vertical = false } = {}) {
    const [w, h] = vertical ? [50, 100] : [100, 50];
    const line = vertical ? '<path d="M7 50h36" />' : '<path d="M50 7v36" />';
    const halves = vertical ? halfHtml(a, 0, 0) + halfHtml(b, 0, 50) : halfHtml(a, 0, 0) + halfHtml(b, 50, 0);
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">`
        + `<rect x="1.2" y="1.2" width="${w - 2.4}" height="${h - 2.4}" rx="7" class="t-body"/>`
        + `<g class="t-line" stroke-width="2" stroke-linecap="round">${line}</g>${halves}</svg>`;
}

export const tileName = (tile) => {
    const [a, b] = pipsOf(tile);
    return isDouble(tile) ? `${a}のダブル` : `${a}と${b}`;
};

// 牌（表）。a・b を渡すと、その向きで描く（列の中の向き）。渡さなければ tile の小さい目が先
export function tileHtml(tile, { a, b, cls = '', attrs = '', vertical = false } = {}) {
    const [x, y] = pipsOf(tile);
    return `<div class="tile ${vertical ? 'v' : 'h'} ${cls}" data-tile="${tile}" ${attrs} role="img" aria-label="${tileName(tile)}">${tileSvg(a ?? x, b ?? y, { vertical })}</div>`;
}

// 列の端の目の印（枠だけの牌の半分に、その目を描く）。side：L・R
export function endHtml(pip, side, { cls = '', attrs = '' } = {}) {
    return `<div class="end ${cls}" data-side="${side}" ${attrs}><svg viewBox="0 0 50 50" aria-hidden="true"><rect x="1.5" y="1.5" width="47" height="47" rx="8" class="e-body"/>${halfHtml(pip, 0, 0)}</svg></div>`;
}

// 最初の牌を置く場所
export const startHtml = ({ cls = '', attrs = '' } = {}) => `<div class="end start ${cls}" data-side="R" ${attrs}><span>ここに<br>最初の牌</span></div>`;

// 裏向きの牌（相手の手札の枚数の印）
export const backHtml = (cls = '') => `<span class="tile back ${cls}" aria-hidden="true"></span>`;
