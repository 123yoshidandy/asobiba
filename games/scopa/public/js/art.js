/**
 * カードの絵（自作の SVG と HTML）。イタリアのカードにならって、スートは コイン・カップ・剣・棍棒 の4つ
 * マークの記号は symbol としてページに一度だけ入れ、use で使い回す
 * 色は、コインが金、カップが赤、剣が青、棍棒が緑（形でも見分けられる）
 * 数のカード（A〜7）はマークを数だけ並べ、絵札（J・Q・K）は大きな文字とマーク。右下の小さな丸に札の数（J=8・Q=9・K=10）
 */

import { suitOf, rankLabel, valueOf, cardName, SETTEBELLO, SUITS, SUIT_NAMES } from './game.js';

const SUIT_PATHS = {
    D: '<path fill-rule="evenodd" d="M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6zm0 3a6.8 6.8 0 1 1 0 13.6 6.8 6.8 0 0 1 0-13.6z"/><path d="M12 8.4l1.1 2.5 2.7.3-2 1.8.6 2.7-2.4-1.4-2.4 1.4.6-2.7-2-1.8 2.7-.3z"/>',
    C: '<path d="M4.6 2.6h14.8c.4 5.6-1.6 9.6-5.8 10.6l-.1 4.6H17v3.6H7v-3.6h3.5l-.1-4.6C6.2 12.2 4.2 8.2 4.6 2.6z"/>',
    S: '<path d="M12 1.6l2.5 3.3v9.7h-5V4.9z"/><path d="M6.4 14.6h11.2v2.4H6.4z"/><path d="M10.8 17h2.4v3.4h-2.4z"/><circle cx="12" cy="21.4" r="1.7"/>',
    B: '<g transform="rotate(40 12 12)"><rect x="10.5" y="9" width="3" height="13.4" rx="1.3"/><rect x="8" y="1.6" width="8" height="11.4" rx="3.6"/></g>'
};

export { SUIT_NAMES, cardName };

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit s-${suit} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// 数のカードのマークの並び（札の中の位置。左から・上から %）
const COL_L = 46;
const COL_R = 78;
const COL_C = 62;
const PIPS = {
    1: [[COL_C, 50]],
    2: [[COL_C, 24], [COL_C, 76]],
    3: [[COL_C, 22], [COL_C, 50], [COL_C, 78]],
    4: [[COL_L, 24], [COL_R, 24], [COL_L, 76], [COL_R, 76]],
    5: [[COL_L, 24], [COL_R, 24], [COL_C, 50], [COL_L, 76], [COL_R, 76]],
    6: [[COL_L, 22], [COL_R, 22], [COL_L, 50], [COL_R, 50], [COL_L, 78], [COL_R, 78]],
    7: [[COL_L, 22], [COL_R, 22], [COL_C, 36], [COL_L, 50], [COL_R, 50], [COL_L, 78], [COL_R, 78]]
};

// カードの表。左に数字とマーク、中央にマーク（絵札は大きな文字）
export function cardHtml(card, { cls = '', attrs = '' } = {}) {
    const suit = suitOf(card);
    const rank = rankLabel(card);
    const value = valueOf(card);
    const face = value >= 8;
    const body = face
        ? `<span class="face">${rank}</span>${suitIcon(suit, 'pip small')}<span class="val" aria-hidden="true">${value}</span>`
        : PIPS[value].map(([x, y]) => `<span class="pip-slot" style="left:${x}%;top:${y}%">${suitIcon(suit, `pip${value === 1 ? ' big' : ''}`)}</span>`).join('');
    return `<div class="card c-${suit} ${card === SETTEBELLO ? 'sette' : ''} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}">
        <span class="corner"><b>${rank}</b>${suitIcon(suit)}</span>${body}
    </div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;

export { SUITS };
