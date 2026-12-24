/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { tile } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    change: () => `${tile(27)}${note('緑を決まりに捨てると「偶数の枚数」で競う')}`,
    tie: () => `${tile(6)}${note('＞')}${tile(13)}${note('同じ7なら赤が強い')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
