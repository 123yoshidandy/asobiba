/**
 * 牌の絵（自作の SVG と HTML）
 * 牌は、横長（100×50）と縦長（50×100）の SVG。目の数は点で描き、目ごとに色を変える（0 は空白）
 * ダブル12まで使うので、7 以上の目は点を小さくして詰める。数えにくいので、右下に目の数字も添える（手札・端の印・遊び方の図）
 */

import { pipsOf, isDouble, chainOf } from './game.js';

// 1つの目（50×50 の枠の中）の点の位置。右下の角は数字のために空ける
const GRID3 = [13, 25, 37];
const ROWS4 = [8, 18.7, 29.3, 40];
const grid = (cols, rows, skip = []) => rows.flatMap(y => cols.map(x => [x, y])).filter((_, i) => !skip.includes(i));
const PIP_AT = {
    0: [],
    1: [[25, 25]],
    2: [[14, 14], [36, 36]],
    3: [[13, 13], [25, 25], [37, 37]],
    4: [[14, 14], [36, 14], [14, 36], [36, 36]],
    5: [[14, 14], [36, 14], [25, 25], [14, 36], [36, 36]],
    6: [[14, 11], [36, 11], [14, 25], [36, 25], [14, 39], [36, 39]],
    7: [[14, 11], [36, 11], [14, 25], [25, 25], [36, 25], [14, 39], [36, 39]],
    8: grid(GRID3, GRID3, [4]),
    9: grid(GRID3, GRID3),
    10: grid([12, 38], ROWS4).concat([[25, 8], [25, 40]]),
    11: grid([12, 25, 38], ROWS4, [7]),
    12: grid([12, 25, 38], ROWS4)
};
// 目ごとの点の色（数えやすいように）
export const PIP_COLORS = ['#1c2a24', '#c93a3a', '#2f6fb8', '#2e8b57', '#d28a14', '#7b4bc0', '#1c2a24',
    '#138a8c', '#c2468b', '#8a5a2b', '#6f8a14', '#2a3f8f', '#b0252a'];

const dotSize = (pip) => (pip <= 6 ? 4.6 : pip <= 9 ? 4.1 : 3.2);

const halfHtml = (pip, x, y) => PIP_AT[pip]
    .map(([cx, cy]) => `<circle cx="${x + cx}" cy="${y + cy}" r="${dotSize(pip)}" fill="${PIP_COLORS[pip]}"/>`).join('')
    + (pip > 0 ? `<text class="num" x="${x + 48.5}" y="${y + 48}" text-anchor="end" font-size="10.5" font-weight="800">${pip}</text>` : '');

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
    return `<div class="tile ${vertical ? 'v' : 'h'} ${isDouble(tile) ? 'dbl' : ''} ${cls}" data-tile="${tile}" ${attrs} role="img" aria-label="${tileName(tile)}">${tileSvg(a ?? x, b ?? y, { vertical })}</div>`;
}

// 列の端の目の印（枠だけの半分の牌に、その目を描く）
export function endHtml(pip, { cls = '', attrs = '' } = {}) {
    return `<div class="end ${cls}" ${attrs}><svg viewBox="0 0 50 50" aria-hidden="true"><rect x="1.5" y="1.5" width="47" height="47" rx="8" class="e-body"/>${halfHtml(pip, 0, 0)}</svg></div>`;
}

// 真ん中のエンジン（その局のダブル）の印。列の左端に置く
export const hubHtml = (engine, cls = '') => `<div class="hub ${cls}" title="エンジン ${engine}-${engine}" aria-label="エンジン ${engine}のダブル"><span>${engine}</span></div>`;

// 裏向きの牌（相手の手札・山札の印）
export const backHtml = (cls = '') => `<span class="tile back ${cls}" aria-hidden="true"></span>`;

// 列の1本分（見出しと、エンジンから端まで）。画面と遊び方の図で同じものを使う
// title・meta・says は、呼ぶ側でエスケープした HTML を渡す。tiles は列の牌の id の並び（向きは chainOf で復元する）
export function trackHtml({ id, title, meta = '', says = '', tiles, engine, end, marker = false, open = false, openLabel = 'ダブル', cls = '', fresh = [], endCls = '', endAttrs = '' }) {
    const chain = chainOf(tiles, engine);
    const badges = `${marker ? '<span class="badge mark">目印</span>' : ''}${open ? `<span class="badge dbl">${openLabel}</span>` : ''}`;
    return `<div class="track ${marker ? 'marked' : ''} ${open ? 'open-double' : ''} ${cls}" data-train="${id}">
        <div class="t-head"><span class="t-name">${title}</span>${badges}${says}<span class="t-meta">${meta}</span></div>
        <div class="t-scroll">${hubHtml(engine)}${chain.map(entry => tileHtml(entry.tile, { a: entry.a, b: entry.b, cls: fresh.includes(entry.tile) ? 'fresh' : '' })).join('')}${endHtml(end, { cls: endCls, attrs: endAttrs })}</div>
    </div>`;
}
