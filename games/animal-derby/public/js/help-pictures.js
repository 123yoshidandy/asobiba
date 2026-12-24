/**
 * 遊び方の図：画面と同じどうぶつの絵（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：stack / trap / tile / final
 */

import { animalIcon, coinIcon } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const stack = (list, text) => `<div class="pic-col"><span class="pic-stack">${list.map(a => animalIcon(a)).join('')}</span>${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body, lines) => `<div class="pic">${body}<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div></div>`;

const SCENES = {
    stack: () => pic(`${stack([2, 0], '下から ぶた・うさぎ')}${arrow}${stack([2, 0, 3], 'ねこのマスへ乗る')}`,
        ['下の<b>ぶた</b>が動くと、上の<b>うさぎ</b>も一緒', '来たほうが上に乗る。上ほど順位が先']),
    trap: () => pic(`<div class="pic-col"><span class="pic-trap">+1</span>${note('もう1マス進む')}</div><div class="pic-col"><span class="pic-trap minus">−1</span>${note('戻って下にもぐる')}</div>`,
        ['踏まれるたびに、持ち主が<b>1コイン</b>']),
    tile: () => pic(`<div class="pic-col">${animalIcon(4)}<span class="pic-trap">5</span></div>`,
        ['区間の終わりに、1位なら <b>+5</b>', '2位なら <b>+1</b>、ほかは <b>−1</b>']),
    final: () => pic(`${stack([1], '全体の1位に')}<div class="pic-col">${coinIcon()}${note('8・5・3…')}</div>`,
        ['早く当てた人ほど多い', '外すと <b>−1</b>'])
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
