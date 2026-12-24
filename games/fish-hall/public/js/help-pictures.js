/**
 * 遊び方の図：画面と同じ魚の札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { fishHtml, gaugeHtml } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    water: () => `${gaugeHtml({ size: 8, fish: [2, 0] })}${note('水8のうち3を使用（青い目盛り）')}`,
    tank: () => `${fishHtml(0)}${fishHtml(0)}${fishHtml(0)}${note('同じ魚3匹で+3。')}${fishHtml(6)}${fishHtml(10)}${note('肉食と小魚は一緒にできません')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
