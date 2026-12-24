/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cardHtml } from './art.js';
import { PAIRS } from './cards.js';

// 上が top、下が bottom の札
const card = (top, bottom) => {
    const id = PAIRS.findIndex(([a, b]) => a === Math.min(top, bottom) && b === Math.max(top, bottom));
    return cardHtml(id * 2 + (top > bottom ? 1 : 0));
};
const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    card: () => `${card(3, 8)}${note('上が3。逆さにすると8')}`,
    combo: () => `${card(5, 2)}${card(5, 9)}${note('同じ数の組')}${card(4, 7)}${card(5, 1)}${card(6, 2)}${note('続きの組')}`,
    beat: () => `${card(7, 1)}${card(7, 3)}${note('は')}${card(8, 2)}${card(9, 4)}${note('より強い（同じ枚数なら同じ数の組）')}`,
    scout: () => `${card(2, 6)}${card(3, 9)}${card(4, 8)}${note('の端の4を取り、手札の好きな所へ。逆さの8にもできる')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
