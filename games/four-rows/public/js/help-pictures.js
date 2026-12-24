/**
 * 遊び方の図：画面と同じ用紙とサイコロで、小さな場面を描く（docs/help-pictures.md）
 */

import { die } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const cell = (text, cls = '') => `<span class="cell ${cls}">${text}</span>`;

const SCENES = {
    skip: () => `${cell('×', 'done')}${cell(3, 'skip')}${cell('×', 'done')}${cell(5)}${cell(6)}${note('3は飛ばしたので、もう付けられない')}`,
    dice: () => `${die(3)}${die(4)}${note('白の和 7 は全員')}${die(3)}${die(6, 'd0')}${note('白＋赤の 9 は番の人だけ')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
