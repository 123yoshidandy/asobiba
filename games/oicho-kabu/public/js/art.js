/**
 * トランプ風の札（1〜10）の絵（自作の SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い緑がかった黒
 * 大きい札（pips: true）は、数字の数だけスートを並べる。小さい札は、数字とスートだけ
 */

import { suitOf, rankOf } from './game.js';

const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>'
};

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };
export const rankLabel = (card) => String(rankOf(card));
export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;
const colorOf = (card) => (suitOf(card) === 'H' || suitOf(card) === 'D' ? 'red' : 'black');

// 数字ごとのスートの置き場所（札の中の割合。x：左から、y：上から）
const L = 30;
const R = 70;
const PIPS = {
    1: [[50, 50]],
    2: [[50, 24], [50, 76]],
    3: [[50, 22], [50, 50], [50, 78]],
    4: [[L, 24], [R, 24], [L, 76], [R, 76]],
    5: [[L, 24], [R, 24], [50, 50], [L, 76], [R, 76]],
    6: [[L, 24], [R, 24], [L, 50], [R, 50], [L, 76], [R, 76]],
    7: [[L, 24], [R, 24], [50, 37], [L, 50], [R, 50], [L, 76], [R, 76]],
    8: [[L, 24], [R, 24], [50, 37], [L, 50], [R, 50], [50, 63], [L, 76], [R, 76]],
    9: [[L, 22], [R, 22], [L, 41], [R, 41], [50, 50], [L, 59], [R, 59], [L, 78], [R, 78]],
    10: [[L, 22], [R, 22], [50, 31], [L, 41], [R, 41], [L, 59], [R, 59], [50, 69], [L, 78], [R, 78]]
};

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${suit === 'H' || suit === 'D' ? 'red' : 'black'} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

const pipsHtml = (card) => {
    const suit = suitOf(card);
    const big = rankOf(card) === 1 ? ' big' : '';
    return `<span class="pips" aria-hidden="true">${PIPS[rankOf(card)].map(([x, y]) => `<svg class="pip${big}${y > 50 ? ' flip' : ''}" style="left:${(50 + (x - 50) * 0.85).toFixed(1)}%;top:${(27 + (y - 22) * 0.84).toFixed(1)}%" viewBox="0 0 24 24"><use href="#suit-${suit}"/></svg>`).join('')}</span>`;
};

// カードの表。左上に数字とスート（小さくても読めるように）。pips：中にスートを数字の数だけ並べる
export function cardHtml(card, { cls = '', attrs = '', pips = false } = {}) {
    return `<div class="card ${colorOf(card)} ${pips ? 'faced' : ''} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}"><b class="rank">${rankLabel(card)}</b>${suitIcon(suitOf(card))}${pips ? pipsHtml(card) : ''}</div>`;
}

export const backHtml = (cls = '', attrs = '') => `<div class="card back ${cls}" ${attrs} aria-hidden="true"></div>`;
