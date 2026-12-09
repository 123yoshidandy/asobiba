/**
 * トランプの絵（SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * ハート・ダイヤは赤、スペード・クラブは濃い紺。色だけに頼らないよう、どの札にもスートの形を2か所に描く
 * 札は重ねて並べるので、ランクとスートは左上にまとめ、少し見えていれば読めるようにする
 */

import { suitOf, rankOf, isRed } from './game.js';

// スートの番号（0 スペード・1 ハート・2 ダイヤ・3 クラブ）の順
const SUIT_PATHS = [
    '<path d="M12 2.2c-3.5 4.8-8.4 7.2-8.4 11.3a4.1 4.1 0 0 0 7.2 2.7l-1.5 5.6h5.4l-1.5-5.6a4.1 4.1 0 0 0 7.2-2.7c0-4.1-4.9-6.5-8.4-11.3z"/>',
    '<path d="M12 21.4S3.4 16 3.4 9.9A4.6 4.6 0 0 1 12 7.5a4.6 4.6 0 0 1 8.6 2.4c0 6.1-8.6 11.5-8.6 11.5z"/>',
    '<path d="M12 2 19.8 12 12 22 4.2 12z"/>',
    '<circle cx="12" cy="7.2" r="4.2"/><circle cx="7" cy="13.6" r="4.2"/><circle cx="17" cy="13.6" r="4.2"/><path d="M12 11.4 9.6 21.8h4.8z"/><circle cx="12" cy="12.4" r="2.1"/>'
];

export const SUIT_NAMES = ['スペード', 'ハート', 'ダイヤ', 'クラブ'];
export const RANK_LABELS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const rankLabel = (card) => RANK_LABELS[rankOf(card)];
export const cardName = (card) => `${SUIT_NAMES[suitOf(card)]}の${rankLabel(card)}`;

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${SUIT_PATHS.map((path, suit) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// 札の中身。左上にランクとスート、下に大きくスート（絵札は大きく文字）
function cardInner(card) {
    const suit = suitOf(card);
    const rank = rankLabel(card);
    const face = rankOf(card) >= 10;
    return `<div class="card-in">
        <div class="card-face">
            <span class="corner${rank === '10' ? ' ten' : ''}"><b>${rank}</b>${suitIcon(suit)}</span>
            ${face ? `<span class="court">${rank}</span>` : ''}${suitIcon(suit, face ? 'pip small' : 'pip')}
        </div>
    </div>`;
}

const colorClass = (card) => (isRed(card) ? 'red' : 'black');

// 盤の上の札（位置は ui.js が transform で決める）
export function createCardElement(card) {
    const el = document.createElement('div');
    el.className = `card ${colorClass(card)}`;
    el.dataset.card = String(card);
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', cardName(card));
    el.innerHTML = cardInner(card);
    return el;
}

// 置いて見せるだけの札（タイトルの絵・遊び方の図）
export const cardHtml = (card, { cls = '' } = {}) => `<div class="card static ${colorClass(card)} ${cls}" role="img" aria-label="${cardName(card)}">${cardInner(card)}</div>`;
