/**
 * トランプの絵（SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い紺。色だけに頼らないよう、どの札にもスートの形を2か所に描く
 * どのマークが出るかは、遊び方（マークの種類の数 suits）で決まる（game.js の suitOf）
 */

import { suitOf, rankOf, isRed } from './game.js';

// スートの番号（0 スペード・1 ハート・2 ダイヤ・3 クラブ）の順
const SUIT_PATHS = [
    '<path d="M12 2.6c-3.6 4.6-8.2 7-8.2 11a4 4 0 0 0 7 2.7l-1.4 5.3h5.2l-1.4-5.3a4 4 0 0 0 7-2.7c0-4-4.6-6.4-8.2-11z"/>',
    '<path d="M12 21s-8.4-5.3-8.4-11.2A4.5 4.5 0 0 1 12 7.4a4.5 4.5 0 0 1 8.4 2.4C20.4 15.7 12 21 12 21z"/>',
    '<path d="M12 2.4 19.4 12 12 21.6 4.6 12z"/>',
    '<circle cx="12" cy="7.3" r="4.1"/><circle cx="7.1" cy="13.5" r="4.1"/><circle cx="16.9" cy="13.5" r="4.1"/><path d="M12 11.6 9.7 21.6h4.6z"/><circle cx="12" cy="12.5" r="2"/>'
];

export const SUIT_NAMES = ['スペード', 'ハート', 'ダイヤ', 'クラブ'];
export const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const rankLabel = (card) => RANK_LABELS[rankOf(card)];
export const cardName = (card, suits) => `${SUIT_NAMES[suitOf(card, suits)]}の${rankLabel(card)}`;

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${SUIT_PATHS.map((path, suit) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// 札の中身（表と裏）。表は、左上にランクとスート、下に大きくスート（絵札は大きく文字）
function cardInner(card, suits) {
    const suit = suitOf(card, suits);
    const rank = rankLabel(card);
    const face = rankOf(card) >= 10;
    return `<div class="card-in">
        <div class="card-face">
            <span class="corner"><b>${rank}</b>${suitIcon(suit)}</span>
            ${face ? `<span class="court">${rank}</span>` : ''}${suitIcon(suit, face ? 'pip small' : 'pip')}
        </div>
        <div class="card-back"></div>
    </div>`;
}

const colorClass = (card, suits) => (isRed(suitOf(card, suits)) ? 'red' : 'black');

// 盤の上の札（位置は ui.js が transform で決める）。同じ札でも、マークの種類の数が変わると見た目が変わるので、始めるたびに作り直す
export function createCardElement(card, suits) {
    const el = document.createElement('div');
    el.className = `card ${colorClass(card, suits)} down`;
    el.dataset.card = String(card);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', cardName(card, suits));
    el.innerHTML = cardInner(card, suits);
    return el;
}

// 置いて見せるだけの札（タイトルの絵・遊び方の図）。suits は、札のマークを決めるための数（4 なら4つのマークそのまま）
export const cardHtml = (card, { cls = '', suits = 4 } = {}) => `<div class="card static ${colorClass(card, suits)} ${cls}" role="img" aria-label="${cardName(card, suits)}">${cardInner(card, suits)}</div>`;
export const backHtml = (cls = '') => `<div class="card static down ${cls}" aria-hidden="true"><div class="card-in"><div class="card-back"></div></div></div>`;
