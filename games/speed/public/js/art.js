/**
 * トランプの絵（自作の SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * 早出しのゲームなので、数字を真ん中に大きく描く（スートは色と小さな記号で添える）
 */

import { cardRank, cardSuit, cardLabel, isJoker, isRed, RANK_LABELS } from './game.js';

const SUIT_IDS = ['S', 'C', 'H', 'D'];
const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>',
    J: '<path d="M12 2.2l2.6 6.3 6.8.5-5.2 4.4 1.7 6.6L12 16.4 6.1 20l1.7-6.6L2.6 9l6.8-.5z"/>'
};

export const symbolsSvg = () => Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('');

const suitIcon = (id, cls = '') => `<svg class="suit ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${id}"/></svg>`;

// カードの表。真ん中に大きく数字、左上と下にスート
export function cardHtml(card, cls = '') {
    const color = isRed(card) ? 'red' : 'black';
    if (isJoker(card)) {
        return `<div class="card joker ${color} ${cls}" role="img" aria-label="${cardLabel(card)}">${suitIcon('J', 'corner')}<span class="rank">★</span><span class="joker-word">JOKER</span></div>`;
    }
    const id = SUIT_IDS[cardSuit(card)];
    return `<div class="card ${color} ${cls}" role="img" aria-label="${cardLabel(card)}">${suitIcon(id, 'corner')}<span class="rank">${RANK_LABELS[cardRank(card) - 1]}</span>${suitIcon(id, 'pip')}</div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;
