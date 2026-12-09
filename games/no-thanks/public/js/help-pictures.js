/**
 * 遊び方の図：画面と同じカード（cardHtml・cardBackHtml）・取ったカードの札（runsHtml）・チップ（chipIcon）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：pass / take / nochips / run / fill / score / end
 */

import { cardHtml, cardBackHtml, chipIcon, runsHtml } from './art.js';
import { REMOVED_COUNT, DECK_COUNT, cardPoints, scoreOf } from './game.js';

const card = (c, note = '') => `<div class="pic-card">${cardHtml(c)}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const back = (note = '') => `<div class="pic-card">${cardBackHtml()}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
// ui.js の mini-pot と同じ、チップの数の印
const chips = (n, note = '') => `<div class="pic-card"><span class="pic-pot">${chipIcon()}<b>×${n}</b></span>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const cards = (list) => `<div class="pic-group">${list.map(c => cardHtml(c)).join('')}</div>`;
const runs = (list, note = '') => `<div class="pic-card"><span class="runs">${runsHtml(list)}</span>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕ 置けない</span>';

const SCENES = {
    // ノーサンキュー：チップを1枚カードに置いて、次の人へ
    pass: () => pic(`${card(26, 'めくられた')}${chips(4, 'カードの上')}${arrow()}${card(26)}${chips(5, '1枚増える')}${caption(['<b>ノーサンキュー</b>：チップを1枚置いて、次の人の番へ'])}`),

    // 取る：カードと上のチップを全部もらう
    take: () => pic(`${card(26)}${chips(4, 'カードの上')}${arrow()}${card(26, '手元に')}${chips(4, '手元に')}${caption(['<b>取る</b>：カードと上のチップを全部もらう', `失点 ${26} − チップ4 ＝ <b>${scoreOf([26], 4)}</b>`, '次のカードがめくられ、続けてあなたの番'])}`),

    // チップがなければ取るしかない
    nochips: () => pic(`${chips(0, 'あなた')}${card(17)}${'<span class="pic-mark ng">✕ ノーサンキュー</span>'}${caption(['チップがなければ、<b>取るしかない</b>'])}`),

    // 連続した数：いちばん小さい数だけ数える
    run: () => pic(`${cards([13, 14, 15, 16])}${arrow()}${runs([13, 14, 15, 16], '1つの札')}${caption([`13・14・15・16 は <b>${cardPoints([13, 14, 15, 16])}点</b>`, 'いちばん小さい数だけ'])}`),

    // すき間を埋めると、失点が減ることもある
    fill: () => pic(`${runs([13, 15], `${cardPoints([13, 15])}点`)}${arrow('＋')}${card(14)}${arrow()}${runs([13, 14, 15], `${cardPoints([13, 14, 15])}点`)}${caption(['すき間を埋めて、つながると<b>失点が減る</b>'])}`),

    // 得点：カードの失点 − チップの数
    score: () => {
        const mine = [13, 14, 15, 16, 25];
        return pic(`${runs(mine, '取ったカード')}${chips(6, 'チップ')}${caption([`${cardPoints(mine)} − 6 ＝ <b>${scoreOf(mine, 6)}点</b>`, '少ない人の勝ち'])}`);
    },

    // 終わり：9枚は伏せて除き、24枚を使う。最後のカードが取られたら終わり
    end: () => pic(`${back(`除く ${REMOVED_COUNT}枚`)}${back(`使う ${DECK_COUNT}枚`)}${caption(['最後のカードが取られたら<b>終わり</b>'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
