/**
 * トランプの絵（自作の SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い紺。ジョーカーは星
 */

import { suitOf, rankOf, isJoker } from './game.js';

const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>',
    J: '<path d="M12 2.6l2.7 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8l-5.7 3.3 1.4-6.4-4.9-4.4 6.5-.7z"/>'
};

export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート' };
export const rankLabel = (card) => (rankOf(card) === 'T' ? '10' : rankOf(card));
export const cardName = (card) => (isJoker(card) ? 'ジョーカー' : `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`);

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit) => `<svg class="suit" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// カードの表：上に数字、下にスート（小さくても読めるように、数字を大きく）
export function faceHtml(card, cls = '') {
    if (isJoker(card)) {
        return `<span class="pc joker ${cls}" role="img" aria-label="ジョーカー">${suitIcon('J')}<i>JOKER</i></span>`;
    }
    const color = suitOf(card) === 'H' || suitOf(card) === 'D' ? 'red' : 'black';
    return `<span class="pc ${color} ${cls}" role="img" aria-label="${cardName(card)}"><b>${rankLabel(card)}</b>${suitIcon(suitOf(card))}</span>`;
}

// カードの裏
export const backHtml = (cls = '') => `<span class="pc back ${cls}" aria-hidden="true"></span>`;
