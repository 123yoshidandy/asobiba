/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：flow / start / meld / deadwood / knock / layoff / score
 * 組になるか・デッドウッドの点・レイオフできるか・得点は、ゲームの判定（meldShape・bestArrangement・layoffInto・scoreKnock）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import {
    HAND_SIZE, KNOCK_MAX, GIN_BONUS, UNDERCUT_BONUS, meldShape, bestArrangement, layoffInto, scoreKnock, cardPoints, sortCards
} from './game.js';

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
    return block(`${row(cards, { cls: meld ? '' : 'ng' })}${meld ? okMark(okText) : ngMark(ngText)}`);
};

// 手札を組に分けた形：組は寄せて、デッドウッドは離して薄く並べる
const arranged = (hand) => {
    const { melds, deadwood, points } = bestArrangement(hand);
    const groups = melds.map(m => `<span class="pic-group">${row(sortCards(m, 'suit'))}</span>`).join('');
    const rest = deadwood.length > 0 ? `<span class="pic-group dead">${row(sortCards(deadwood))}</span>` : '';
    return { html: `<span class="pic-hand">${groups}${rest}</span>`, points, melds, deadwood };
};

const SCENES = {
    // 番の流れ：取る → 捨てる（またはノック）
    flow: () => pic(`${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('9H', { cls: 'sm' })}</span>`, '①山札か捨て札から取る')}${arrow}${block(row(['KC']), '②1枚捨てる')}${caption([`はじめの手札は${HAND_SIZE}枚（取ると11枚、捨てて10枚）`, `デッドウッドが${KNOCK_MAX}点以下なら、捨てるかわりに「ノック」`])}`),

    // はじめの上札：取るか、パスか
    start: () => pic(`${block(row(['8S']), 'はじめの上札')}${block(row(['8H', '8D']), 'この手札なら取る')}${block(row(['KD', '3C']), '役に立たなければパス')}${caption(['配る人でない人から順に、取るかパスを決める', '2人ともパスしたら、配る人でない人が山札から引いて始める'])}`),

    // 組：セットとラン
    meld: () => pic(`${tryMeld(['7S', '7H', '7D'], 'セット', '')}${tryMeld(['7S', '7H', '7D', '7C'], '4枚まで', '')}${tryMeld(['4D', '5D', '6D'], 'ラン', '')}${tryMeld(['QS', 'KS', 'AS'], '', 'A は K の次に続かない')}${tryMeld(['4D', '5H', '6D'], '', 'マークが違う')}`),

    // デッドウッド：組に入らない札の点
    deadwood: () => {
        const hand = ['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'KD', 'AH', '2D'];
        const a = arranged(hand);
        const sums = a.deadwood.map(cardPoints);
        return pic(`${block(a.html, '組に分けた手札')}${caption([
            `組に入らない札が<b>デッドウッド</b>：${sums.join('＋')}＝<b>${a.points}点</b>`,
            `A は${cardPoints('AS')}点・2〜10 はその数・J Q K は${cardPoints('KS')}点`,
            '分け方は、デッドウッドが最も少なくなるものを数える'
        ])}`);
    },

    // ノックとジン
    knock: () => {
        const knockHand = ['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', '2D'];
        const ginHand = ['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', 'QC'];
        const bigHand = ['3S', '4S', '5S', '7H', '7D', '9C', 'KC', 'QD', '2H', 'AD'];
        const k = arranged(knockHand);
        const g = arranged(ginHand);
        const b = arranged(bigHand);
        return pic(`${block(k.html, `デッドウッド ${k.points}点：${k.points <= KNOCK_MAX ? 'ノックできる' : '多い'}`)}${block(g.html, `デッドウッド ${g.points}点：ジン`)}${block(`${b.html}`, `デッドウッド ${b.points}点：${b.points <= KNOCK_MAX ? 'ノックできる' : 'まだノックできない'}`)}${caption([`ノックは、1枚捨てたあとの10枚で数える（${KNOCK_MAX}点以下）`])}`);
    },

    // レイオフ：ノックされたら、相手の組に札を足す
    layoff: () => {
        const run = { id: 'x', ...meldShape(['3S', '4S', '5S']) };
        const set = { id: 'y', ...meldShape(['7H', '7D', '7C']) };
        const lay = (meld, card, okText, ngText) => {
            const next = layoffInto(meld, card);
            return block(`<span class="pic-row">${row(meld.cards)}${arrow}${row(next ? next.cards : meld.cards, { cls: next ? '' : 'ng' })}</span>${next ? okMark(okText) : ngMark(ngText)}`, `手札：${cardHtml(card, { cls: 'sm' })}`);
        };
        return pic(`${lay(run, '6S', 'ランの端に足せる', '')}${lay(run, '8S', '', '続いていない')}${lay(set, '7S', '4枚目になる', '')}${caption(['ノックされた側だけが足せる（ジンのときは足せない）', '足した札の点だけ、自分のデッドウッドが減る'])}`);
    },

    // 点の数え方：ノック・ジン・アンダーカット
    score: () => {
        const knock = scoreKnock(4, 17);
        const gin = scoreKnock(0, 12);
        const under = scoreKnock(6, 3);
        return pic(`${block(`<span class="pic-line"><span class="pic-pts">4 対 17</span>${okMark('ノック')}</span>`, `ノックした人が ${knock.points}点（17−4）`)}${block(`<span class="pic-line"><span class="pic-pts">0 対 12</span>${okMark('ジン')}</span>`, `ジンの人が ${gin.points}点（12＋${GIN_BONUS}）`)}${block(`<span class="pic-line"><span class="pic-pts">6 対 3</span>${okMark('アンダーカット')}</span>`, `相手が ${under.points}点（差3＋${UNDERCUT_BONUS}）`)}${caption([
            '左の数は「ノックした人 対 相手」のデッドウッド',
            `相手のデッドウッドが、ノックした人と同じか少ないと、アンダーカットで相手の得点（差の点＋${UNDERCUT_BONUS}点）`
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
