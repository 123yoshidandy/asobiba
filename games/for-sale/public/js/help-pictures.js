/**
 * 遊び方の図：画面と同じ物件カード・小切手・コイン（art.js の propertyHtml・checkHtml・coinIcon）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * （競りと売りの小さな絵は、ui.js の renderHelpPictures が #help-bid・#help-sell に入れる）
 *   場面：raise / pass / last / sell / score
 */

import { propertyHtml, checkHtml, coinIcon } from './art.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const prop = (card, text = '', cls = '') => `<div class="pic-card">${propertyHtml(card, { cls })}${note(text)}</div>`;
const check = (value, text = '') => `<div class="pic-card">${checkHtml(value)}${note(text)}</div>`;
// ui.js の bid-badge と同じ、コインの枚数の印
const bid = (n, text = '', top = false) => `<div class="pic-card"><span class="bid-badge ${top ? 'top' : ''}">${coinIcon()}${n}</span>${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const down = '<span class="pic-arrow" aria-hidden="true">↓</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const SCENES = {
    // 上げる：今の最高額より多いコインを出す
    raise: () => pic(`${bid(4, '今の最高額', true)}${arrow}${bid(6, '上げる')}<span class="pic-mark ng">✕ 4以下</span>${caption(['今の最高額より多いコインを出して上げる'])}`),

    // 降りる：残っている中で一番安い物件を取り、出したコインの半分（切り捨て）が戻る
    pass: () => {
        const put = 5;
        return pic(`${prop(3, '一番安い', 'pic-pick')}${prop(12)}${prop(27)}${bid(put, '出した分')}${arrow}${bid(Math.floor(put / 2), '戻る')}${caption([`降りたら、残りで<b>一番安い</b>物件を取る`, `出した${put}枚の半分（切り捨て）、${Math.floor(put / 2)}枚が戻る`])}`);
    },

    // 最後に残った人：一番高い物件を取り、出したコインは全部払う
    last: () => pic(`${prop(3)}${prop(12)}${prop(27, '一番高い', 'pic-pick')}${bid(6, '全部払う')}${caption(['最後に残った人は<b>一番高い</b>物件を取り、出したコインを全部払う', 'その人が次の競りを始める'])}`),

    // 売り：全員が同時に物件を出し、高い物件から順に高い小切手をもらう
    sell: () => {
        const rows = [['A', 20, 9], ['B', 28, 13], ['C', 8, 0]];
        return pic(`${rows.map(([who, card, value]) => `<div class="pic-col">${note(who)}${propertyHtml(card)}${down}${checkHtml(value)}</div>`).join('')}${caption(['出した物件が<b>高い順</b>に、高い小切手をもらう', 'A 20 → 9、B 28 → 13、C 8 → 0'])}`);
    },

    // 得点：小切手の合計＋残りのコイン
    score: () => {
        const checks = [13, 9, 0];
        const coins = 4;
        const sum = checks.reduce((s, v) => s + v, 0);
        return pic(`<div class="pic-card"><span class="pic-row">${checks.map(v => checkHtml(v)).join('')}</span>${note('小切手')}</div>${bid(coins, '残りのコイン')}${caption([`${checks.join(' + ')} ＝ ${sum}、コイン${coins}枚を足して <b>${sum + coins}点</b>`, '一番多い人の勝ち'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
