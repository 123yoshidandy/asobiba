/**
 * 遊び方の図：画面と同じマス（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { squareHtml, carHtml } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (from, cars = {}) => `<div class="pic-row">${[0, 1, 2, 3].map(i => squareHtml('port', from + i, cars[i] ?? '', { no: false })).join('')}</div>`;

const SCENES = {
    corner: () => `${row(9, { 0: carHtml(0) })}${note('限り5の角を速さ7で通ると、熱が2枚')}`,
    slip: () => `${row(2, { 0: carHtml(0), 1: carHtml(1) })}${note('→')}${row(2, { 1: carHtml(1), 2: carHtml(0) })}${note('すぐ前に車がいると2マス進む')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
