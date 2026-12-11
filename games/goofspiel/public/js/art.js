/**
 * 札の絵（自作の SVG と HTML）
 * スートの記号は symbol としてページに一度だけ入れ、use で使い回す
 * 席ごとにスートが決まっている（ハート・ダイヤは赤、スペード・クラブは濃い緑がかった黒）。賞品の札は金の枠と星で、手札と見分ける
 */

import { suitOfSeat, labelOf, ROUNDS } from './game.js';

const SUIT_PATHS = {
    H: '<path d="M12 21.2s-8.6-5.4-8.6-11.4A4.6 4.6 0 0 1 12 7.3a4.6 4.6 0 0 1 8.6 2.5c0 6-8.6 11.4-8.6 11.4z"/>',
    D: '<path d="M12 2.2 19.6 12 12 21.8 4.4 12z"/>',
    S: '<path d="M12 2.4C8.2 7 3.6 9.6 3.6 13.6a4.1 4.1 0 0 0 7.1 2.8L9.4 21.8h5.2l-1.3-5.4a4.1 4.1 0 0 0 7.1-2.8c0-4-4.6-6.6-8.4-11.2z"/>',
    C: '<circle cx="12" cy="7.4" r="4.2"/><circle cx="7" cy="13.4" r="4.2"/><circle cx="17" cy="13.4" r="4.2"/><path d="M12 11.5 9.6 21.8h4.8z"/><circle cx="12" cy="12.6" r="2"/>',
    P: '<path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3 6.1 20.6l1.3-6.6L2.5 9.4l6.6-.8z"/>'
};

export const SUIT_NAMES = { C: 'クラブ', D: 'ダイヤ', S: 'スペード', H: 'ハート', P: '賞品' };

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

const colorOf = (suit) => (suit === 'H' || suit === 'D' ? 'red' : suit === 'P' ? 'gold' : 'black');

export const suitIcon = (suit, cls = '') => `<svg class="suit ${colorOf(suit)} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// 札の表。左上に数とスート、右下に大きくスート（絵札は大きく文字）
// seat：持ち主の席（スートが決まる）。seat が null なら賞品の札
export function cardHtml(value, { seat = null, cls = '', attrs = '' } = {}) {
    const suit = seat === null ? 'P' : suitOfSeat(seat);
    const label = labelOf(value);
    const face = value >= 11 || value === 1;
    const name = seat === null ? `賞品の${label}` : `${SUIT_NAMES[suit]}の${label}`;
    return `<div class="card ${colorOf(suit)} ${seat === null ? 'prize' : ''} ${cls}" data-v="${value}" ${attrs} role="img" aria-label="${name}">
        <span class="corner"><b>${label}</b>${suitIcon(suit)}</span>
        ${face ? `<span class="face">${label}</span>${suitIcon(suit, 'pip small')}` : suitIcon(suit, 'pip')}
    </div>`;
}

export const backHtml = ({ cls = '', attrs = '' } = {}) => `<div class="card back ${cls}" ${attrs}></div>`;

// 数の並び（1〜13）の小さな表。on に入っている数だけ明るく、ほかは薄く出す（持っている札・まだ出ていない賞品）
// mark：強調する数（今の賞品など）
export function numberStripHtml(on, { label = '', mark = null, mini = false } = {}) {
    const have = new Set(on);
    const cells = Array.from({ length: ROUNDS }, (_, i) => i + 1).map(v =>
        `<span class="nk${have.has(v) ? '' : ' out'}${v === mark ? ' mark' : ''}">${labelOf(v)}</span>`).join('');
    return `<div class="nstrip${mini ? ' mini' : ''}" role="img" aria-label="${label}">${cells}</div>`;
}
