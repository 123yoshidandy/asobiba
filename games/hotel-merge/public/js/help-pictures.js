/**
 * 遊び方の図：画面と同じマス（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cellHtml, joinsOf } from './art.js';
import { HOTELS, TIER_NAMES, SAFE_SIZE, priceOf } from './hotel.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (values, size = 0) => `<div class="pic-row">${values.map((v, i) => cellHtml(v, i, { size, cls: joinsOf(values, i, values.length) })).join('')}</div>`;

const SCENES = {
    found: () => `${row([-1, null])}${note('となりに置くと →')}${row([0, 0])}`,
    merge: () => `${row([0, 0, null, 2])}${note('すき間に置くと →')}${row([0, 0, 0, 0])}`,
    safe: () => `${row([4, 4, 4], SAFE_SIZE)}${note('9マス以上は、黒い外枠と錠の印')}`,
    price: () => `<table class="price-table"><tr><th>マス</th>${TIER_NAMES.map(t => `<th>${t}</th>`).join('')}</tr>${[[2, '2'], [3, '3'], [4, '4'], [5, '5'], [6, '6〜8'], [9, '9〜13'], [14, '14〜18'], [19, '19〜']]
        .map(([size, label]) => `<tr><td>${label}</td>${[0, 2, 4].map(h => `<td>${priceOf(h, size)}</td>`).join('')}</tr>`).join('')}</table>${note(HOTELS.map(h => `${h.mark}＝${TIER_NAMES[h.tier]}`).join(' '))}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
