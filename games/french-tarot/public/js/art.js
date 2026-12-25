/**
 * タロットの札の絵（自作の SVG と HTML）
 * スートの札はトランプの4つの記号。切り札は大きな数字と太陽と月の飾り、愚者は旅人の星
 */

import { EXCUSE, isTrump, isBout, suitOf, trumpNumber, SUIT_NAMES } from './rules.js';

const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>'
};
// 切り札の飾り：太陽と三日月
const ORNAMENT = '<circle cx="12" cy="12" r="4.4"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4M4.6 4.6l2.8 2.8M16.6 16.6l2.8 2.8M19.4 4.6l-2.8 2.8M7.4 16.6l-2.8 2.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>';
// 愚者：星と旅の杖
const FOOL = '<path d="M9 2l2 4.6 5 .5-3.8 3.3 1.1 4.9L9 12.8l-4.3 2.5 1.1-4.9L2 7.1l5-.5z"/><path d="M13 13l8 9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="19" cy="17" r="2.4"/>';
const FACE_NAMES = { J: '従者', C: '騎士', Q: '女王', K: '王' };
const FACE_MARKS = {
    J: '',
    C: '<path d="M5 20h14v-2H5zM7 17c0-4 2-5 3-7l-4 1 1-4 6-3 1 2c4 1 4 5 4 11z"/>',
    Q: '<path d="M4 8l4 3 4-7 4 7 4-3-2 11H6z"/>',
    K: '<path d="M11 2h2v2h2v2h-2v2h-2V6H9V4h2zM4 10l5 3 3-4 3 4 5-3-2 10H6z"/>'
};

export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardName = (card) => (card === EXCUSE ? '愚者' : isTrump(card) ? `切り札の${trumpNumber(card)}` : `${SUIT_NAMES[suitOf(card)]}の${FACE_NAMES[card[0]] ?? rankLabel(card)}`);

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}<symbol id="ornament" viewBox="0 0 24 24">${ORNAMENT}</symbol><symbol id="fool" viewBox="0 0 24 24">${FOOL}</symbol></svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${suit === 'H' || suit === 'D' ? 'red' : 'black'} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

export function cardHtml(card, { cls = '', attrs = '' } = {}) {
    const open = (extra) => `<div class="card ${extra} ${isBout(card) ? 'bout' : ''} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}">`;
    if (card === EXCUSE) return `${open('excuse')}<span class="corner"><b>★</b></span><svg class="pip fool" viewBox="0 0 24 24" aria-hidden="true"><use href="#fool"/></svg></div>`;
    if (isTrump(card)) return `${open('trump')}<span class="num">${trumpNumber(card)}</span><svg class="orn" viewBox="0 0 24 24" aria-hidden="true"><use href="#ornament"/></svg></div>`;
    const suit = suitOf(card);
    const face = FACE_MARKS[card[0]];
    const mark = face ? `<svg class="pip rank-mark" viewBox="0 0 24 24" aria-hidden="true">${face}</svg>` : suitIcon(suit, 'pip');
    return `${open(suit === 'H' || suit === 'D' ? 'red' : 'black')}<span class="corner"><b>${rankLabel(card)}</b>${suitIcon(suit)}</span>${mark}</div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;
