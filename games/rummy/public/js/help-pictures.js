/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：deal / flow / meld / layoff / score
 * 組になるか・足せるか・得点は、ゲームの判定（meldShape・layoffInto・scoreRound・handPoints）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import { HAND_SIZES, points500, meldShape, layoffInto, scoreRound, handPoints, cardPoints } from './game.js';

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
    // 配り方：人数ごとの手札の枚数と、最初の捨て札
    deal: () => pic(`${block(`<span class="pic-row">${backHtml('sm')}${backHtml('sm')}${backHtml('sm')}</span>`, `手札：2人は${HAND_SIZES[2]}枚、3〜4人は${HAND_SIZES[3]}枚`)}${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('9H', { cls: 'sm' })}</span>`, '山札と、表向きの捨て札')}`),

    // 番の流れ：取る → 出す・足す → 捨てる
    flow: () => pic(`${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('9H', { cls: 'sm' })}</span>`, '①山札か捨て札から取る')}${arrow}${block(row(['5S', '6S', '7S']), '②組を出す・組に足す')}${arrow}${block(row(['KC']), '③1枚捨てる')}${caption(['②は、できるだけ何回でも（しなくてもよい）', '手札がなくなれば、そこで上がり'])}`),

    // 組：セットとラン
    meld: () => pic(`${tryMeld(['7S', '7H', '7D'], 'セット', '')}${tryMeld(['7S', '7H', '7D', '7C'], '4枚まで', '')}${tryMeld(['4D', '5D', '6D'], 'ラン', '')}${tryMeld(['AS', '2S', '3S'], 'A は2の前に', '')}${tryMeld(['QS', 'KS', 'AS'], 'A は K の後にも', '')}${tryMeld(['KS', 'AS', '2S'], '', 'K をまたげない')}${tryMeld(['4D', '5H', '6D'], '', 'マークが違う')}`),

    // 場の組に足す
    layoff: () => {
        const run = { id: 'x', ...meldShape(['3S', '4S', '5S']) };
        const set = { id: 'y', ...meldShape(['7H', '7D', '7C']) };
        const lay = (meld, card, okText, ngText) => {
            const next = layoffInto(meld, card);
            return block(`<span class="pic-row">${row(meld.cards)}${arrow}${row(next ? next.cards : meld.cards, { cls: next ? '' : 'ng' })}</span>${next ? okMark(okText) : ngMark(ngText)}`, `手札：${cardHtml(card, { cls: 'sm' })}`);
        };
        return pic(`${lay(run, '6S', 'ランの端に足せる', '')}${lay(run, '8S', '', '続いていない')}${lay(set, '7S', '4枚目になる', '')}${caption(['足せるのは、だれの組でもよい', '足した札の分だけ、手札が減る'])}`);
    },

    // ラミー500：捨て札をまとめて取る
    five: () => pic(`${block(row(['9C', '5H', 'KD', '2S']), '捨て札（右が上）')}${arrow}${block(row(['3H', '4H', '5H']), '♥5 と上の2枚を取り、♥5 をすぐ使う')}${caption([`A は${points500('AS')}点・J Q K は${points500('KS')}点・2〜10 はその数`])}`),

    // 点の数え方：上がった人が、ほかの人の残りをもらう
    score: () => {
        const hands = { b: ['KD', '4C'], c: ['9H', 'AS', '2D'] };
        const points = [0, handPoints(hands.b), handPoints(hands.c)];
        const result = scoreRound(points, 0);
        const parts = [hands.b, hands.c].map(h => handPoints(h)).join('＋');
        return pic(`${block(row(hands.b), `残り ${points[1]}点`)}${block(row(hands.c), `残り ${points[2]}点`)}${caption([
            `上がった人が <b>${parts}＝${result.points}点</b> をもらう`,
            `A は${cardPoints('AS')}点・2〜10 はその数・J Q K は${cardPoints('KS')}点`
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
