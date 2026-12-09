/**
 * 遊び方の図：画面と同じ品物のカード・芸者の札・列に置く細い札（art.js の cardHtml・geishaHtml・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：secret / discard / gift / compete / favor / win
 */

import { cardHtml, cardBackHtml, geishaHtml, chipHtml } from './art.js';
import { GEISHA, POINTS_TO_WIN, GEISHAS_TO_WIN } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, cls = '') => `<span class="pic-row ${cls}">${cards.join('')}</span>`;
const item = (g, cls = '') => cardHtml(g, { cls });
const group = (cards, text = '', cls = '') => `<div class="pic-card">${row(cards, cls)}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const stack = (body) => `<div class="pic-stack">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
// ui.js の renderBoard と同じ列（上が相手の側、真ん中が芸者の札、下が自分の側）
const column = (g, opCount, meCount, favor, text) => `<div class="pic-col"><div class="pic-side op">${chipHtml(g).repeat(opCount)}</div>${geishaHtml(g, favor)}<div class="pic-side me">${chipHtml(g).repeat(meCount)}</div>${note(text)}</div>`;

const SCENES = {
    // 秘密：1枚を伏せて取っておく。ラウンドの終わりに自分の側に置く
    secret: () => pic(`${group([item(3)], '手札の1枚')}${arrow}<div class="pic-card"><div class="pic-side me">${chipHtml(3, 'secret')}</div>${note('自分の側に伏せる')}</div>${caption(['秘密：ラウンドの終わりに開けて、自分の側に置く'])}`),

    // 放棄：2枚を伏せて捨てる。このラウンドでは数えない
    discard: () => pic(`${group([item(1), item(5)], '手札の2枚')}${arrow}${group([cardBackHtml(), cardBackHtml()], '捨てる', 'pic-dim')}${ng('数えない')}${caption(['放棄：2枚を伏せて捨てる'])}`),

    // 贈り物：3枚を見せ、相手が1枚取る。残りの2枚は自分の側に置く
    gift: () => pic(stack(`${group([item(3), item(5), item(1)], '見せる3枚')}<div class="pic-line">${group([item(5, 'pic-op')], '相手が取る')}${group([item(3), item(1)], '自分の側')}</div>`) + caption(['贈り物：相手が選んだ1枚は相手の側、残りは自分の側'])),

    // 競争：2枚ずつの2組を見せ、相手が1組取る。残りの1組は自分の側に置く
    compete: () => pic(stack(`<div class="pic-line">${group([item(1), item(1)], '1組目', 'pic-grp')}${group([item(6), item(2)], '2組目', 'pic-grp')}</div><div class="pic-line">${group([item(6, 'pic-op'), item(2, 'pic-op')], '相手が取る')}${group([item(1), item(1)], '自分の側')}</div>`) + caption(['競争：相手が選んだ1組は相手の側、残りは自分の側'])),

    // ラウンドの終わり：置いたカードの多い方が好意を得る。同じ数なら動かない
    favor: () => pic(`${column(6, 2, 3, 'favor-me', '自分')}${column(5, 2, 2, '', '動かない')}${column(0, 2, 0, 'favor-op', '相手')}${caption(['芸者ごとに、置いたカードの多い方が好意を得る', '同じ数なら、好意の印は動かない'])}`),

    // 勝ち：好意を得た芸者の点数の合計が11点以上か、4人以上
    win: () => {
        const mine = [6, 5, 0];
        const sum = mine.reduce((s, g) => s + GEISHA[g].value, 0);
        return pic(`${mine.map(g => `<div class="pic-col">${geishaHtml(g, 'favor-me')}</div>`).join('')}${caption([`${mine.map(g => GEISHA[g].value).join(' + ')} ＝ <b>${sum}点</b>`, `好意の点数が${POINTS_TO_WIN}点以上、または${GEISHAS_TO_WIN}人以上で勝ち`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
