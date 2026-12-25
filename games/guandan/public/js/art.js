/**
 * トランプの絵（自作の SVG と HTML）
 * マークの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い緑がかった黒。ジョーカーは星（小は紫、大は赤）
 */

import { suitOf, numberOf, rankName, isJoker, isWild, SMALL } from './rules.js';

const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>',
    star: '<path d="M12 2.2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.4l-6.1 3.4 1.4-6.8L2.2 9.3l6.9-.8z"/>'
};

export const SUIT_NAMES = { S: 'スペード', H: 'ハート', D: 'ダイヤ', C: 'クラブ' };
export const cardName = (card) => (isJoker(card) ? rankName(numberOf(card)) : `${SUIT_NAMES[suitOf(card)]}の${rankName(numberOf(card))}`);

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${suit === 'H' || suit === 'D' ? 'red' : suit === 'star' ? 'star' : 'black'} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// カードの表。左上に数字とマークを横に並べる（縦に重ねても読めるように）。level を渡すと万能札に印を付ける
export function cardHtml(card, { cls = '', attrs = '', level = null } = {}) {
    const wild = level !== null && isWild(card, level) ? 'wild' : '';
    if (isJoker(card)) {
        const small = card.startsWith(SMALL);
        return `<div class="card joker ${small ? 'small-joker' : 'big-joker'} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}">
            <span class="corner"><b>${small ? '小' : '大'}</b>${suitIcon('star')}</span>${suitIcon('star', 'pip')}
        </div>`;
    }
    const suit = suitOf(card);
    const color = suit === 'H' || suit === 'D' ? 'red' : 'black';
    return `<div class="card ${color} ${wild} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}${wild ? '（万能札）' : ''}">
        <span class="corner"><b>${rankName(numberOf(card))}</b>${suitIcon(suit)}</span>${suitIcon(suit, 'pip')}
    </div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;
