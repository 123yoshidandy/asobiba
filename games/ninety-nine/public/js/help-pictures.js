/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / turn / choice / trump / out
 * 足した結果の合計は、ゲームの判定（deltasOf）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { deltasOf, LIMIT } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const one = (card, text, cls = '') => `<div class="pic-card">${cardHtml(card, { cls })}${text}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
// 合計の表示（danger：99に近い）
const total = (value, text = '合計') => `<div class="pic-card"><span class="pic-total ${value >= 90 ? 'danger' : ''}">${value}</span>${note(text)}</div>`;

const SCENES = {
    // 目的：99を超えさせない。出せなくなった人は脱落
    goal: () => pic(`${total(95)}${arrow}${one('8H', mark(deltasOf('8H', 95).length > 0, '99を超える'), 'pic-ng')}${caption(['合計が99を超える札しか出せなければ、脱落', '最後まで残った1人の勝ち'])}`),

    // 番のすすめ方：1枚出して合計に足し、山札から1枚引く
    turn: () => pic(`${total(38, '今の合計')}${one('7S', note('出す札'))}${arrow}${total(38 + 7, '7を足す')}${arrow}<div class="pic-card">${backHtml()}${note('山札から1枚')}</div>${caption(['1枚出して、手札を3枚に戻す'])}`),

    // A と 10：選べる札。J・Q は +10
    choice: () => {
        const t = 60;
        const [lo, hi] = deltasOf('AD', t);
        const [minus, plus] = deltasOf('TC', t);
        return pic(`${total(t, '今の合計')}${arrow}${one('AD', note(`+${lo} か +${hi}`))}${one('TC', note(`${minus < 0 ? '−' : '+'}${Math.abs(minus)} か +${plus}`))}${one('QH', note('+10'))}${caption(['AとTC（10）は、足し方を選ぶ', 'J・Qは +10'])}`);
    },

    // 切り札：4 は逆回り、9 はパス、K は99
    trump: () => pic(`${one('4C', note('逆回り'), 'pic-pick')}${one('9D', note('合計そのまま'), 'pic-pick')}${one('KS', note(`合計が${LIMIT}に`), 'pic-pick')}${caption(['4・9・Kは、合計がいくつでも出せる', 'Kを出すと、次の人はかなりピンチ'])}`),

    // 脱落：どれを出しても99を超える
    out: () => {
        const hand = ['6D', 'JS', '8C'];
        const t = 94;
        return pic(`${total(t)}${arrow}<div class="pic-card"><span class="pic-row">${hand.map(card => cardHtml(card, { cls: 'pic-ng' })).join('')}</span>${mark(false, 'どれも超える')}</div>${caption(['この手札では出せないので、脱落', '手札を見せて捨てる'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
