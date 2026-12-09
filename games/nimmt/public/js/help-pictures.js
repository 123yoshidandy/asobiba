/**
 * 遊び方の図：画面と同じカード（cardHtml・cardBackHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：order / place / sixth / lower / bulls
 */

import { cardHtml } from './art.js';
import { ROW_LIMIT, bullsOf, sumBulls, targetRow } from './game.js';

const card = (c, { note = '', cls = '' } = {}) => `<div class="pic-card">${cardHtml(c, { cls })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
// ui.js の mini-row と同じ形の列（新しいカードは枠で目立たせる）
const row = (cards, newCard = null) => `<div class="mini-row">${cards.map(c => cardHtml(c)).join('')}${newCard === null ? '' : `<span class="arrow" aria-hidden="true">←</span>${cardHtml(newCard, { cls: 'new' })}`}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body, cls = '') => `<div class="pic ${cls}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕ 置けない</span>';

const SCENES = {
    // 出す：全員が同時に出し、小さい順に列へ
    order: () => pic(`<div class="pic-group">${[34, 12, 21].map(c => cardHtml(c)).join('')}</div>${arrow()}<div class="pic-group">${[12, 21, 34].map(c => cardHtml(c)).join('')}</div>${caption(['みんなが出したカードを<b>小さい順</b>に、1枚ずつ列へ置く'])}`),

    // 置く列：末尾がカードより小さく、差がいちばん小さい列
    place: () => {
        const rows = [[12, 18], [20, 23], [30, 33]];
        const target = targetRow(rows, 25);
        return pic(`<div class="pic-stack">${rows.map((r, i) => (i === target ? row(r, 25) : row(r))).join('')}</div>${caption([
            '25を出すと、末尾が25より小さい列は 18（差7）と 23（差2）',
            '<b>差がいちばん小さい</b> 23 の列の後ろに置く'
        ])}`);
    },

    // 6枚目：その列の5枚を引き取り、出したカードが新しい列の先頭
    sixth: () => {
        const cards = [40, 44, 47, 50, 52];
        return pic(`<div class="pic-stack">${row(cards, 58)}</div>${caption([
            `${ROW_LIMIT}枚の列に置くと6枚目`,
            `${ROW_LIMIT}枚を引き取る：牛の頭 ${cards.map(bullsOf).join(' + ')} = <b>${sumBulls(cards)}</b>`,
            '58が新しい列の先頭になる'
        ])}`);
    },

    // どの列にも置けない：好きな列を選んで引き取る
    lower: () => pic(`<div class="pic-card"><div class="mini-row">${[20, 31, 44, 57].map(c => cardHtml(c)).join('')}</div><span class="pic-note">列の末尾</span></div>${card(8, { note: '出した', cls: 'pic-ng' })}${ng}${caption(['どの列の末尾よりも小さい', '<b>好きな列</b>を選んで引き取り、8が新しい列の先頭になる'])}`),

    // 牛の頭の数
    bulls: () => pic(`${[3, 5, 10, 11, 55].map(c => card(c, { note: `${bullsOf(c)}頭` })).join('')}${caption(['ふつうは1頭', '5の倍数は2頭、10の倍数は3頭、ぞろ目は5頭、55は7頭'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
