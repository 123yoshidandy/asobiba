/**
 * 遊び方の図：画面と同じマス（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cellHtml } from './art.js';
import { rentOf, SQUARES } from './town.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
// 格子の位置を外して、横に並べる
const flat = (i, opts) => cellHtml(i, { ...opts, tag: 'span' }).replace(/style="grid-area:[^"]*"/, '');

const SCENES = {
    cell: () => `${flat(1, {})}${note('空き地 →')}${flat(1, { owner: 0 })}${note('買う →')}${flat(1, { owner: 0, houses: 2 })}${note('建物')}`,
    rent: () => `<table class="rent-table"><tr><th></th><th>そのまま</th><th>そろう</th><th>▲</th><th>▲▲</th><th>▲▲▲</th></tr>${[1, 23].map(i => `<tr><th>${SQUARES[i].name}</th>${[0, 1, 2, 3, 4].map(n => `<td>${rentOf(i, n)}</td>`).join('')}</tr>`).join('')}</table>`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
