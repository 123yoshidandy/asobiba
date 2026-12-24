/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * index.html の節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 */

import { tileHtml } from './art.js';
import { BLACK, WHITE } from './game.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (list) => `<span class="pic-row">${list.map(([color, value, cls]) => tileHtml(color, value, { cls: cls ?? '' })).join('')}</span>`;
const line = (body) => `<div class="pic-line">${body}</div>`;
const pic = (body) => `<div class="pic">${body}</div>`;

const SCENES = {
    order: () => pic([
        line(`${row([[BLACK, 2], [WHITE, 2], [WHITE, 5], [BLACK, 9]])}${note('小さい順。同じ 2 は黒が左')}`),
        line(`${row([[BLACK, null], [WHITE, null], [WHITE, null], [BLACK, null]])}${note('相手からは色だけ見える')}`)
    ].join('')),
    guess: () => pic([
        line(`${row([[WHITE, 3, 'open'], [BLACK, null, 'pick'], [WHITE, 8, 'open']])}${note('黒の？は 4〜8 のどれか')}`),
        line(`${note('「6」と言って当たれば')}${row([[BLACK, 6, 'open']])}${note('表になる')}`)
    ].join('')),
    miss: () => pic(line(`${note('はずれると、引いた札を表にして入れる')}${row([[WHITE, 1], [BLACK, 4, 'open'], [WHITE, 10]])}`)),
    out: () => pic(line(`${row([[BLACK, 0, 'open'], [WHITE, 4, 'open'], [BLACK, 7, 'open'], [WHITE, 11, 'open']])}${note('全部表になると負け')}`))
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
