/** 遊び方の図（カードの絵は実際の札と同じもの） */

import { cardHtml } from './art.js';

const card = (c, note = '') => `<figure class="hp-card">${cardHtml(c)}<figcaption>${note}</figcaption></figure>`;
const row = (...items) => `<div class="hp-row">${items.join('')}</div>`;

const PICTURES = {
    cards: () => row(card('AD', '11点'), card('3C', '10点'), card('KS', '4点'), card('QB', '3点'), card('JD', '2点'))
        + '<p class="hp-note">強さは A・3・王・馬・兵・7・6・5・4・2 の順。合計は120点です。</p>',
    follow: () => row(card('7C', '最初の札'), card('AC', '勝ち'), card('KS', '勝てない')),
    trump: () => row(card('AC', '最初の札'), card('2D', '切り札の勝ち')) + '<p class="hp-note">（コインが切り札のとき）</p>'
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach((el) => { el.innerHTML = PICTURES[el.dataset.pic]?.() ?? ''; });
}
