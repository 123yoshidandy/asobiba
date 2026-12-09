/**
 * トランプの絵（SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い紺。色だけに頼らないよう、どの札にもスートの形を2か所に描く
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
export const RANK_LABELS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];
export const rankLabel = (card) => RANK_LABELS[rankOf(card)];
// 短い名前（'♣10'）。文の中で、残す札を並べるときに使う
export const shortName = (card) => `${['♠', '♥', '♦', '♣'][suitOf(card)]}${rankLabel(card)}`;
export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${SUIT_PATHS.map((path, suit) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// 札の表の中身。左上にランクとスート、下に大きくスート（絵札と A は大きく文字）
function faceInner(card) {
    const suit = suitOf(card);
    const rank = rankLabel(card);
    const face = rankOf(card) >= 9;
    return `<span class="corner"><b>${rank}</b>${suitIcon(suit)}</span>
            ${face ? `<span class="court">${rank}</span>` : ''}${suitIcon(suit, face ? 'pip small' : 'pip')}`;
}

// 札の中身（表と裏）。card が null なら、裏だけ
const cardInner = (card) => `<div class="card-in"><div class="card-face">${card === null ? '' : faceInner(card)}</div><div class="card-back"></div></div>`;

const colorClass = (card) => (isRed(card) ? 'red' : 'black');

// 手札の札（大きさは --cw・--ch。ui.js が決める）。card が null なら、裏向きの札
export function createCardElement(card = null) {
    const el = document.createElement('div');
    el.className = 'card down';
    el.setAttribute('role', 'img');
    el.innerHTML = cardInner(null);
    if (card !== null) {
        setCard(el, card);
        el.classList.remove('down');
    }
    return el;
}

// 札の表の中身を入れ替える（向きは変えない。引き換えで、同じ要素に別の札を入れる）
export function setCard(el, card) {
    el.classList.remove('red', 'black');
    el.classList.add(colorClass(card));
    el.dataset.card = String(card);
    el.setAttribute('aria-label', cardName(card));
    el.querySelector('.card-face').innerHTML = faceInner(card);
}

// 置いて見せるだけの札（タイトルの絵・遊び方の図）
export const cardHtml = (card, { cls = '' } = {}) => `<div class="card static ${colorClass(card)} ${cls}" role="img" aria-label="${cardName(card)}">${cardInner(card)}</div>`;
export const backHtml = (cls = '') => `<div class="card static down ${cls}" aria-hidden="true">${cardInner(null)}</div>`;
