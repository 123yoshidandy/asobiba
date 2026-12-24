/** 遊び方の図（駒の絵は実際の駒と同じもの） */

import { komaHtml } from './art.js';
import { TYPES, COUNTS, POINTS } from './game.js';

const fig = (html, note) => `<figure class="hp-item">${html}<figcaption>${note}</figcaption></figure>`;
const row = (...items) => `<div class="hp-row">${items.join('')}</div>`;

const PICTURES = {
    pieces: () => row(...TYPES.map((t) => fig(komaHtml(t), `${COUNTS[t]}枚<br>${POINTS[t]}点`))),
    receive: () => row(fig(komaHtml('S'), '攻め'), fig(komaHtml('S'), '受け'), fig(komaHtml('N'), '次の攻め')),
    lead: () => row(fig(komaHtml(null), '伏せる'), fig(komaHtml('G'), '攻め')),
    double: () => row(fig(komaHtml('H'), '伏せ'), fig(komaHtml('H'), '上がり'), fig('<b class="hp-big">80点</b>', '40点の2倍'))
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach((el) => { el.innerHTML = PICTURES[el.dataset.pic]?.() ?? ''; });
}
