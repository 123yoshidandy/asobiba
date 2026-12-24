/**
 * サイコロとタイルの絵（自作の SVG と HTML）
 * 目は 1〜5 の丸と、6番目の目の星（5点）。タイルは数字と、点の数の穂
 */

import { STAR, tilePoints, faceLabel } from './game.js';

const L = 27;
const M = 50;
const R = 73;
const PIPS = {
    1: [[M, M]],
    2: [[R, L], [L, R]],
    3: [[R, L], [M, M], [L, R]],
    4: [[L, L], [R, L], [L, R], [R, R]],
    5: [[L, L], [R, L], [M, M], [L, R], [R, R]]
};

const STAR_PATH = 'M50 16 60 39 85 41 66 58 72 83 50 70 28 83 34 58 15 41 40 39Z';

// 0 はまだ振っていない面（目なし）
export function dieSvg(value, cls = '') {
    const body = value === STAR
        ? `<path class="star" d="${STAR_PATH}"/>`
        : (PIPS[value] ?? []).map(([x, y]) => `<circle class="pip" cx="${x}" cy="${y}" r="${value === 1 ? 11 : 9}"/>`).join('');
    return `<svg class="die-face ${cls} ${value === 0 ? 'blank' : ''}" viewBox="0 0 100 100" aria-hidden="true"><rect class="face" x="3" y="3" width="94" height="94" rx="20"/>${body}</svg>`;
}

export const dieName = (value) => (value === STAR ? '星' : `${faceLabel(value)}の目`);

// 穂（点の印）
export const sheafSvg = '<svg class="sheaf" viewBox="0 0 12 20" aria-hidden="true"><path d="M6 19V6" /><ellipse cx="6" cy="4" rx="2.2" ry="3.6"/><ellipse cx="2.8" cy="9" rx="2" ry="3.4" transform="rotate(-35 2.8 9)"/><ellipse cx="9.2" cy="9" rx="2" ry="3.4" transform="rotate(35 9.2 9)"/></svg>';

export function tileHtml(tile, { cls = '', attrs = '' } = {}) {
    const points = tilePoints(tile);
    return `<div class="tile p${points} ${cls}" data-tile="${tile}" ${attrs} role="img" aria-label="${tile}のタイル（${points}点）"><b>${tile}</b><span class="sheaves">${sheafSvg.repeat(points)}</span></div>`;
}

// 裏返したタイル・空き
export const goneHtml = (tile, cls = '') => `<div class="tile gone ${cls}" role="img" aria-label="${tile}のタイルはありません"><b>${tile}</b></div>`;
