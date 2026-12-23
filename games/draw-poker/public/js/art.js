/**
 * トランプとチップの絵（自作の SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い緑がかった黒
 */

import { suitOf, JOKER } from './game.js';

const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>'
};

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };
export const rankLabel = (card) => (card[0] === 'T' ? '10' : card[0]);
export const cardName = (card) => (card === JOKER ? 'ジョーカー' : `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`);

// 道化の帽子（3つの角と鈴）
const JOKER_ART = `<svg class="joker-art" viewBox="0 0 48 44" aria-hidden="true"><path d="M9 34 6 13l11 8 7-13 7 13 11-8-3 21z" fill="#7b3f9e"/><path d="M17 23l7-15 7 15-7 11z" fill="#d9483b"/><rect x="8" y="33" width="32" height="6" rx="3" fill="#f2c14e"/><circle cx="6" cy="13" r="3.5" fill="#f2c14e"/><circle cx="24" cy="7" r="3.5" fill="#f2c14e"/><circle cx="42" cy="13" r="3.5" fill="#f2c14e"/></svg>`;
const colorOf = (card) => (suitOf(card) === 'H' || suitOf(card) === 'D' ? 'red' : 'black');

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${suit === 'H' || suit === 'D' ? 'red' : 'black'} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// カードの表。上に数字、下にスート（小さくても読めるように、縦に2つだけ並べる）
export function cardHtml(card, { cls = '', attrs = '' } = {}) {
    if (card === JOKER) return `<div class="card joker ${cls}" data-card="${card}" ${attrs} role="img" aria-label="ジョーカー">${JOKER_ART}<span class="joker-word">JOKER</span></div>`;
    return `<div class="card ${colorOf(card)} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}"><b class="rank">${rankLabel(card)}</b>${suitIcon(suitOf(card))}</div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;

// チップの絵（丸に縁取り）。amount を渡すと、数字を添える
export const chipHtml = (cls = '') => `<i class="chip ${cls}" aria-hidden="true"></i>`;
