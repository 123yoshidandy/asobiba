/**
 * カードの絵（自作の SVG と HTML）。スートは コイン・カップ・剣・棍棒 の4つ（色だけでなく形でも見分けられる）
 * A〜7 はマークを数だけ並べ、兵・馬・王は大きな文字とマーク。点のある札は、右下に点を出す
 */

import { suitOf, rankLabel, rankOf, pointsOf, cardName } from './game.js';

const SUIT_PATHS = {
    D: '<path fill-rule="evenodd" d="M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6zm0 3a6.8 6.8 0 1 1 0 13.6 6.8 6.8 0 0 1 0-13.6z"/><path d="M12 8.4l1.1 2.5 2.7.3-2 1.8.6 2.7-2.4-1.4-2.4 1.4.6-2.7-2-1.8 2.7-.3z"/>',
    C: '<path d="M4.6 2.6h14.8c.4 5.6-1.6 9.6-5.8 10.6l-.1 4.6H17v3.6H7v-3.6h3.5l-.1-4.6C6.2 12.2 4.2 8.2 4.6 2.6z"/>',
    S: '<path d="M12 1.6l2.5 3.3v9.7h-5V4.9z"/><path d="M6.4 14.6h11.2v2.4H6.4z"/><path d="M10.8 17h2.4v3.4h-2.4z"/><circle cx="12" cy="21.4" r="1.7"/>',
    B: '<g transform="rotate(40 12 12)"><rect x="10.5" y="9" width="3" height="13.4" rx="1.3"/><rect x="8" y="1.6" width="8" height="11.4" rx="3.6"/></g>'
};

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit s-${suit} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

const L = 46, R = 78, C = 62;
const PIPS = {
    A: [[C, 48]],
    2: [[C, 24], [C, 72]],
    4: [[L, 24], [R, 24], [L, 70], [R, 70]],
    5: [[L, 22], [R, 22], [C, 47], [L, 72], [R, 72]],
    6: [[L, 22], [R, 22], [L, 47], [R, 47], [L, 72], [R, 72]],
    7: [[L, 22], [R, 22], [C, 34], [L, 47], [R, 47], [L, 72], [R, 72]]
};
PIPS[3] = [[C, 22], [C, 47], [C, 72]];
const FACES = { J: '兵', Q: '馬', K: '王' };

export function cardHtml(card, { cls = '', attrs = '' } = {}) {
    const suit = suitOf(card);
    const rank = rankOf(card);
    const points = pointsOf(card);
    const body = FACES[rank]
        ? `<span class="face">${FACES[rank]}</span>${suitIcon(suit, 'pip small')}`
        : PIPS[rank].map(([x, y]) => `<span class="pip-slot" style="left:${x}%;top:${y}%">${suitIcon(suit, `pip${rank === 'A' ? ' big' : ''}`)}</span>`).join('');
    const label = `${cardName(card)}${points ? `（${points}点）` : ''}`;
    return `<div class="card c-${suit} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${label}">
        <span class="corner"><b>${rankLabel(card)}</b>${suitIcon(suit)}</span>${body}${points ? `<span class="val" aria-hidden="true">${points}点</span>` : ''}
    </div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;
