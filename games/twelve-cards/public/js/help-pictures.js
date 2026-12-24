/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cardHtml } from './art.js';

const up = (v) => cardHtml({ v, up: true });
const down = () => cardHtml({ up: false });
const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    goal: () => `${up(-2)}${up(0)}${up(3)}${up(7)}${up(12)}${note('数がそのまま点。少ないほどよい')}`,
    turn: () => `${up(9)}${note('→ 捨て札の')}${up(1)}${note('と入れ替え')}${note('／ 引いた札を捨てて')}${down()}${note('を開く')}`,
    column: () => `${up(8)}${up(8)}${up(8)}${note('→ 縦の列がそろうと消える')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
