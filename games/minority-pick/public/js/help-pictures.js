/**
 * 遊び方の図：画面と同じ印（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { markHtml } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const many = (side, n) => Array(n).fill(markHtml(side)).join('');

const SCENES = {
    goal: () => `${many('a', 2)}${note('2人')}${many('b', 3)}${note('3人 → 少ない丸の2人に点')}`,
    carry: () => `${many('a', 2)}${many('b', 2)}${note('同じ人数は、点を持ち越し')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
