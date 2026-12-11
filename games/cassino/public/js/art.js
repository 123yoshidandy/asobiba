/**
 * カードの絵（自作の SVG と HTML）。標準の52枚のトランプで、スートは スペード・ハート・ダイヤ・クラブ
 * マークの記号は symbol としてページに一度だけ入れ、use で使い回す
 * 色は、スペードとクラブが黒（濃い緑がかった黒）、ハートとダイヤが赤。形でも見分けられる
 * 数のカード（A〜10）はマークを数だけ並べ、絵札（J・Q・K）は大きな文字とマーク
 */

import { suitOf, rankOf, valueOf, cardName, BIG_CASSINO, LITTLE_CASSINO, SUITS, SUIT_NAMES } from './game.js';

const SUIT_PATHS = {
    S: '<path d="M12 2C9 6 4 9 4 13.2c0 2.4 1.9 4.2 4.2 4.2 1.4 0 2.6-.6 3.3-1.6-.1 1.6-.6 3-1.6 4.2h4.2c-1-1.2-1.5-2.6-1.6-4.2.7 1 1.9 1.6 3.3 1.6 2.3 0 4.2-1.8 4.2-4.2C20 9 15 6 12 2z"/>',
    H: '<path d="M12 21.500C5.500 16 3 12.500 3 9 3 6.200 5.200 4 7.800 4c1.600 0 3.200.9 4.200 2.400C13 4.900 14.600 4 16.200 4 18.800 4 21 6.200 21 9c0 3.500-2.500 7-9 12.500z"/>',
    D: '<path d="M12 1.800l7 10.200-7 10.200-7-10.200z"/>',
    C: '<circle cx="12" cy="7.400" r="4.400"/><circle cx="6.600" cy="14" r="4.400"/><circle cx="17.400" cy="14" r="4.400"/><path d="M10.400 13.500h3.200l1.400 8H9z"/>'
};

export { SUIT_NAMES, cardName };

export const symbolsSvg = () => `<svg width="0" height="0" style="position:absolute" aria-hidden="true">${Object.entries(SUIT_PATHS).map(([suit, path]) => `<symbol id="suit-${suit}" viewBox="0 0 24 24">${path}</symbol>`).join('')}</svg>`;

export const suitIcon = (suit, cls = '') => `<svg class="suit s-${suit} ${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#suit-${suit}"/></svg>`;

// 数のカードのマークの並び（札の中の位置。左から・上から %）。札の左上の数字を避けて、右寄りに置く
const COL_L = 48;
const COL_R = 78;
const COL_C = 63;
const PIPS = {
    1: [[COL_C, 52]],
    2: [[COL_C, 26], [COL_C, 78]],
    3: [[COL_C, 24], [COL_C, 52], [COL_C, 80]],
    4: [[COL_L, 28], [COL_R, 28], [COL_L, 76], [COL_R, 76]],
    5: [[COL_L, 28], [COL_R, 28], [COL_C, 52], [COL_L, 76], [COL_R, 76]],
    6: [[COL_L, 26], [COL_R, 26], [COL_L, 52], [COL_R, 52], [COL_L, 78], [COL_R, 78]],
    7: [[COL_L, 26], [COL_R, 26], [COL_C, 39], [COL_L, 52], [COL_R, 52], [COL_L, 78], [COL_R, 78]],
    8: [[COL_L, 26], [COL_R, 26], [COL_C, 39], [COL_L, 52], [COL_R, 52], [COL_C, 65], [COL_L, 78], [COL_R, 78]],
    9: [[COL_L, 24], [COL_R, 24], [COL_L, 42], [COL_R, 42], [COL_C, 52], [COL_L, 62], [COL_R, 62], [COL_L, 80], [COL_R, 80]],
    10: [[COL_L, 24], [COL_R, 24], [COL_C, 33], [COL_L, 42], [COL_R, 42], [COL_L, 62], [COL_R, 62], [COL_C, 71], [COL_L, 80], [COL_R, 80]]
};

// カードの表。左上に数字とマーク、中央にマーク（絵札は大きな文字）
export function cardHtml(card, { cls = '', attrs = '' } = {}) {
    const suit = suitOf(card);
    const rank = rankOf(card);
    const value = valueOf(card);
    const face = value > 10;
    const body = face
        ? `<span class="face">${rank}</span>${suitIcon(suit, 'pip face-pip')}`
        : PIPS[value].map(([x, y]) => `<span class="pip-slot" style="left:${x}%;top:${y}%">${suitIcon(suit, `pip${value === 1 ? ' big' : ''}`)}</span>`).join('');
    const special = card === BIG_CASSINO ? 'big' : card === LITTLE_CASSINO ? 'little' : '';
    return `<div class="card c-${suit} ${special} ${cls}" data-card="${card}" ${attrs} role="img" aria-label="${cardName(card)}">
        <span class="corner"><b>${rank}</b>${suitIcon(suit)}</span>${body}
    </div>`;
}

export const backHtml = (cls = '') => `<div class="card back ${cls}" aria-hidden="true"></div>`;

// 場の組：重ねた札と、組の数のバッジ。owner は持ち主の名前
export function buildHtml(build, { cls = '', ownerName = '', attrs = '' } = {}) {
    return `<div class="build ${cls}" data-build="${build.id}" ${attrs} role="img" aria-label="${build.value}の組（${ownerName}）">
        <span class="stackcards" style="--n:${build.cards.length}">${build.cards.map(c => cardHtml(c, { cls: 'in-build' })).join('')}</span>
        <span class="b-tag"><b>${build.value}</b><i>${ownerName}</i></span>
    </div>`;
}

export { SUITS };
