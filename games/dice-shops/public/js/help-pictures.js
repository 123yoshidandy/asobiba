/**
 * 遊び方の図：画面と同じサイコロと印（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { die, markHtml } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const bill = (v) => `<span class="note-tag">${v}万</span>`;

const SCENES = {
    place: () => `${die(1)}${die(3)}${die(3)}${die(3)}${die(5)}${note('→ 4の目を3個とも 4番の店へ')}`,
    tie: () => `${bill(7)}${bill(2)}${markHtml(0, 3, 3, 'out')}${markHtml(1, 3, 3, 'out')}${markHtml(2, 3, 1)}${note('3個どうしは打ち消し。1個の人が 7万')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
