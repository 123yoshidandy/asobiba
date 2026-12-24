/** 遊び方の図（板の絵は実際の板と同じもの） */

import { tileSvg } from './art.js';

const fig = (tile, note) => `<figure class="hp-item"><span class="hp-tile">${tileSvg(tile)}</span><figcaption>${note}</figcaption></figure>`;
const row = (...items) => `<div class="hp-row">${items.join('')}</div>`;

const PICTURES = {
    tiles: () => row(fig({ shape: 'I', rot: 0, treasure: null }, 'まっすぐ'), fig({ shape: 'L', rot: 0, treasure: null }, '曲がり角'), fig({ shape: 'T', rot: 0, treasure: 0 }, '三つ又（宝）'))
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach((el) => { el.innerHTML = PICTURES[el.dataset.pic]?.() ?? ''; });
}
