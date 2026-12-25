/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 組になるか・足せるか・点は、ゲームの判定（meldShape・layoffInto・handPoints）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import { CONTRACTS, contractText, meldShape, layoffInto, handPoints } from './rules.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, { cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const block = (inner, text = '') => `<div class="pic-card">${inner}${note(text)}</div>`;

// cards が組になるかを計算して、印を付ける
const tryMeld = (cards, okText, ngText) => {
    const meld = meldShape(cards);
    return block(`${row(meld ? meld.cards : cards, { cls: meld ? '' : 'ng' })}${meld ? okMark(okText) : ngMark(ngText)}`);
};

const SCENES = {
    contracts: () => pic(caption(CONTRACTS.map((_, i) => `<b>${i + 1}回目</b>　${contractText(i + 1)}`))),

    flow: () => pic(`${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('9H0', { cls: 'sm' })}</span>`, '①山札か捨て札から引く')}${arrow}${block(row(['5S0', '5H0', '5D0']), '②課題を出す・足す')}${arrow}${block(row(['KC0']), '③1枚捨てる')}`),

    meld: () => pic(`${tryMeld(['7S0', '7H0', '7D0'], '3枚組', '')}${tryMeld(['4D0', '5D0', '6D0', '7D0'], '4枚続き', '')}${tryMeld(['9H0', 'X0', 'JH0', 'QH0'], 'ジョーカーは10の代わり', '')}${tryMeld(['JS0', 'QS0', 'KS0', 'AS0'], 'A は K の上にも', '')}${tryMeld(['QS0', 'KS0', 'AS0', '2S0'], '', 'K をまたげない')}${tryMeld(['3C0', 'X0', 'X1'], '', 'ジョーカーが多い')}`),

    layoff: () => {
        const run = meldShape(['3S0', '4S0', '5S0', '6S0']);
        const lay = (card, okText, ngText) => {
            const next = layoffInto(run, card);
            return block(`<span class="pic-row">${row(next ? next.cards : run.cards, { cls: next ? '' : 'ng' })}</span>${next ? okMark(okText) : ngMark(ngText)}`, `手札：${cardHtml(card, { cls: 'sm' })}`);
        };
        return pic(`${lay('7S0', '端に足せる', '')}${lay('9S0', '', '続いていない')}${caption(['足せるのは、だれの組でもよい'])}`);
    },

    buy: () => pic(`${block(row(['8H0']), '捨て札の一番上')}${arrow}${block(`<span class="pic-row">${cardHtml('8H0', { cls: 'sm' })}${backHtml('sm')}</span>`, '買うと2枚増える')}`),

    score: () => {
        const left = ['AH0', 'KD0', '7C0', 'X0'];
        return pic(`${block(row(left), '残った手札')}${arrow}${caption([`失点 <b>${handPoints(left)}</b>点`, 'A 15・絵札 10・ジョーカー 15'])}`);
    }
};

export function renderHelpPictures(root) {
    for (const slot of root.querySelectorAll('[data-pic]')) slot.innerHTML = SCENES[slot.dataset.pic]?.() ?? '';
}
