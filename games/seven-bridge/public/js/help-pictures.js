/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：flow / group / run / joker / attach / swap / take / score
 * 出せる・出せないの印や点は、ゲームの判定（analyzeMeld・attachCards・swapJoker・cardUsable・handPoints）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import {
    SEVEN_BONUS, HAND_SIZE, analyzeMeld, attachCards, swapJoker, cardUsable, cardPoints, handPoints, jokerStandsFor, isJoker, isSeven
} from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
// ジョーカーが代わりをしている札を、小さく添える（as：meld の形を渡すと、ランの位置から計算する）
const cardOf = (card, meld) => cardHtml(card, { cls: 'sm', as: meld && isJoker(card) ? asOf(meld, card) : '' });
const asOf = (meld, joker) => (meld.type === 'run' ? jokerStandsFor(meld, joker) : `${'A23456789TJQK'[meld.rank - 1]}*`);
const row = (cards, { cls = '', meld = null } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardOf(c, meld)).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const block = (inner, text = '') => `<div class="pic-card">${inner}${note(text)}</div>`;

// cards が組になるかを計算して、印を付ける
const tryMeld = (cards, okText, ngText) => {
    const meld = analyzeMeld(cards);
    return block(`${row(cards, { cls: meld ? '' : 'ng', meld })}${meld ? okMark(okText) : ngMark(ngText)}`);
};

const SCENES = {
    // 番の流れ：取る → 出す → 捨てる
    flow: () => pic(`${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('9H', { cls: 'sm' })}</span>`, '①山札か捨て札から取る')}${arrow}${block(row(['4D', '5D', '6D']), '②組を出す・付ける')}${arrow}${block(row(['KC']), '③1枚捨てる')}${caption([`はじめの手札は${HAND_SIZE}枚`, '手札がなくなったら上がり'])}`),

    // グループ：同じ数字でマークが違う3〜4枚
    group: () => pic(`${tryMeld(['7S', '7H', '7D'], 'グループ', '')}${tryMeld(['7S', '7H', '7D', '7C'], '4枚まで', '')}${tryMeld(['7S', '7H', '8D'], '', '数字が違う')}`),

    // ラン：同じマークで続く。A は両端
    run: () => pic(`${tryMeld(['4D', '5D', '6D'], 'ラン', '')}${tryMeld(['QS', 'KS', 'AS'], 'A は K の次', '')}${tryMeld(['KS', 'AS', '2S'], '', '回れない')}${tryMeld(['4D', '5H', '6D'], '', 'マークが違う')}`),

    // ジョーカー：どの札の代わりにもなる。本物は2枚以上
    joker: () => pic(`${tryMeld(['7S', 'JO1', '9S'], '8の代わり', '')}${tryMeld(['7H', '7C', 'JO1'], 'どのマークでも', '')}${tryMeld(['7S', 'JO1', 'JO2'], '', '本物が1枚だけ')}`),

    // 付け札：場の組に足す
    attach: () => {
        const run = { id: 'x', ...analyzeMeld(['4D', '5D', '6D']) };
        const group = { id: 'y', ...analyzeMeld(['9S', '9H', '9D']) };
        const attach = (meld, card, okText, ngText) => {
            const next = attachCards(meld, [card]);
            return block(`<span class="pic-row">${row(meld.cards)}${arrow}${row(next ? next.cards : meld.cards, { meld: next })}</span>${next ? okMark(okText) : ngMark(ngText)}`, `手札：${cardHtml(card, { cls: 'sm' })}`);
        };
        return pic(`${attach(run, '7D', '続く札', '')}${attach(run, '9D', '', '続いていない')}${attach(group, '9C', '4枚め', '')}${caption(['場の組は、だれが出したものでもよい'])}`);
    },

    // 入れ替え：ジョーカーの代わりの札を持っていれば、取り返せる
    swap: () => {
        const meld = { id: 'z', ...analyzeMeld(['5C', 'JO1', '7C']) };
        const result = swapJoker(meld, '6C');
        return pic(`${block(row(meld.cards, { meld }), '場の組')}${block(row(['6C']), '手札')}${arrow}${block(row(result.meld.cards), '場の組')}${block(row([result.joker]), '手札に入る')}${caption(['ジョーカーは、あとで好きな組に使える'])}`);
    },

    // 捨て札を取る：すぐ使えるときだけ
    take: () => {
        const top = '8S';
        const usable = (hand) => cardUsable([...hand, top], [], top);
        const yes = ['8H', '8D', '2C'];
        const no = ['3C', 'KD', '5H'];
        const ok = usable(yes);
        const ng = usable(no);
        return pic(`${block(row([top]), '捨て札')}${block(`${row(yes)}${ok ? okMark('組になる。取れる') : ngMark('')}`)}${block(`${row(no, { cls: ng ? '' : 'ng' })}${ng ? okMark('') : ngMark('使えない。取れない')}`)}${caption(['取った札は、使うまで捨てられない'])}`);
    },

    // 点の数え方：残った手札の点。7のボーナス
    score: () => {
        const left = ['3S', 'KH', 'JO1'];
        const sevens = ['7S', '7H', '2C'].filter(isSeven).length;
        const points = handPoints(left);
        return pic(`${block(row(left), `負けた人の残り：${left.map(cardPoints).join('＋')}＝${points}点`)}${block(row(['7S', '7H']), `上がった人が出した7：${sevens}枚`)}`
            + caption([
                `A は${cardPoints('AS')}点・10〜K は${cardPoints('KS')}点・ジョーカーは${cardPoints('JO1')}点`,
                `負けた人1人が払う点：${points}＋${SEVEN_BONUS}×${sevens}（7のボーナス）＝<b>${points + SEVEN_BONUS * sevens}点</b>`
            ]));
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
