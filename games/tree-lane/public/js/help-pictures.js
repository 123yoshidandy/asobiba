/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { tree } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    right: () => `${tree(7)}${note('を持っていても、相手が')}${tree(0)}${note('を持つと 0')}`,
    path: () => `${tree(0)}${note('→')}${tree(10)}${note('→')}${tree(4)}${note('桜の道：3枚＋1で始まる＝4点')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
