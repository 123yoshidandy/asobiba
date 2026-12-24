/**
 * 遊び方の図：画面と同じサイコロとタイル（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * index.html の節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 */

import { dieSvg, tileHtml, goneHtml } from './art.js';

const dice = (faces, cls = '') => `<span class="pic-dice">${faces.map(f => `<span class="die ${cls}">${dieSvg(f)}</span>`).join('')}</span>`;
const note = (text) => `<span class="pic-note">${text}</span>`;
const pic = (body, cls = '') => `<div class="pic ${cls}">${body}</div>`;
const line = (body) => `<div class="pic-line">${body}</div>`;
const tiles = (list, cls = '') => list.map(t => tileHtml(t, { cls })).join('');

const SCENES = {
    goal: () => pic(`${tiles([21, 25, 29, 33])}${note('数が大きいタイルほど点（穂の数）が多い')}`),
    keep: () => pic([
        line(`${dice([1, 3, 3, 4, 5, 5, 6, 6])}`),
        line(`${note('星を2個選ぶ →')}${dice([6, 6], 'held')}${note('合計 10。残り6個を振る')}`),
        line(`${note('次に 5 を選ぶ →')}${dice([6, 6, 5, 5, 5], 'held')}${note('合計 25。星はもう選べない')}`)
    ].join(''), 'pic-stack'),
    take: () => pic([
        line(`${note('合計 26 で止める')}${tiles([23, 24, 25], '')}${note('26がなければ、下でいちばん大きい 25')}`),
        line(`${note('合計 30 で')}${note('CPU の一番上が')}${tileHtml(30)}${note('→ 奪える')}`)
    ].join(''), 'pic-stack'),
    bust: () => pic([
        line(`${note('どの目も選べない')}${dice([3, 3, 5])}${note('（3 と 5 は取り置き済み）')}`),
        line(`${note('自分の一番上を返す')}${tileHtml(23)}${note('場の一番大きいタイルは裏返る')}${goneHtml(36)}`)
    ].join(''), 'pic-stack')
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
