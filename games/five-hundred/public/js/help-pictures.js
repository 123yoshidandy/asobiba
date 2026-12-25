/**
 * 遊び方の図と点の表：画面と同じトランプ（art.js）と、同じ点の決め方（rules.js）で描く（docs/help-pictures.md）
 */

import { cardHtml, strainHtml } from './art.js';
import { STRAINS, LEVEL_CHOICES, trickValue, MISERE_POINTS, OPEN_POINTS } from './rules.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (cards, text, trump = null) => `<div class="pic-card"><span class="pic-row">${cards.map(c => cardHtml(c, { trump })).join('')}</span>${note(text)}</div>`;
const pic = (body) => `<div class="pic">${body}</div>`;

export const scoreTableHtml = () => `<table class="score-table"><caption>切り札の宣言の点</caption>
    <tr><th></th>${STRAINS.map(s => `<th>${strainHtml(s)}</th>`).join('')}</tr>
    ${LEVEL_CHOICES.map(t => `<tr><th>${t}</th>${STRAINS.map(s => `<td>${trickValue(t, s)}</td>`).join('')}</tr>`).join('')}
</table>
<p>ミゼール ${MISERE_POINTS}点（7の上・8の下）、オープンミゼール ${OPEN_POINTS}点（10のダイヤの上・10のハートの下）</p>`;

const SCENES = {
    bowers: () => pic(`${row(['JK'], '最強', 'H')}${row(['JH'], '2番目', 'H')}${row(['JD'], '3番目', 'H')}${row(['AH', 'KH'], 'A・K…', 'H')}`),
    kitty: () => pic(`${row(['4D', '5C', '6H'], '場の3枚を取り、3枚を捨てる')}`),
    table: () => scoreTableHtml()
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
