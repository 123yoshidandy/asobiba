/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：flow / pick / group / joker / call / assaf / half
 * 捨てられる形か・手札の点・ヤニブの点・半分になるかは、ゲームの判定（groupShape・handPoints・scoreRound・halveScore）から計算する
 */

import { cardHtml, backHtml } from './art.js';
import {
    YANIV_MAX, ASSAF_PENALTY, HALVE_STEP, groupShape, groupEnds, handPoints, canYaniv, scoreRound, halveScore, sortCards
} from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards, { cls = '' } = {}) => `<span class="pic-row ${cls}">${cards.map(c => cardHtml(c, { cls: 'sm' })).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const okMark = (text) => `<span class="pic-mark ok">○ ${text}</span>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const block = (inner, text = '') => `<div class="pic-card">${inner}${note(text)}</div>`;

// cards が捨てられる形かを計算して、印を付ける
const tryGroup = (cards, okText, ngText) => {
    const shape = groupShape(cards);
    return block(`${row(shape ? shape.cards : cards, { cls: shape ? '' : 'ng' })}${shape ? okMark(okText) : ngMark(ngText)}`);
};

// 手札の点を計算して、ヤニブできるかを印にする
const tryCall = (hand) => {
    const points = handPoints(hand);
    return block(`${row(sortCards(hand))}${canYaniv(hand) ? okMark(`${points}点：ヤニブできる`) : ngMark(`${points}点：まだできない`)}`);
};

const SCENES = {
    // 番の流れ：捨てる → 引く
    flow: () => pic(`${block(row(['7S', '7H']), '①1枚以上を捨てる')}${arrow}${block(`<span class="pic-row">${backHtml('sm')}${cardHtml('4C', { cls: 'sm' })}</span>`, '②山札か捨て札から1枚引く')}${caption([
        '番の初めに手札が7点以下なら、捨てるかわりに「ヤニブ」',
        'はじめの手札は5枚'
    ])}`),

    // 引ける捨て札：直前の人が捨てた札の端
    pick: () => {
        const thrown = groupShape(['4D', '5D', '6D']).cards;
        const ends = groupEnds(thrown);
        const cards = thrown.map(c => cardHtml(c, { cls: `sm ${ends.includes(c) ? 'pic-win' : 'dim'}` })).join('');
        return pic(`${block(`<span class="pic-row">${cards}</span>`, '直前の人が捨てた札')}${caption([
            '引けるのは、<b>左端か右端</b>の1枚（光っている札）',
            '真ん中の札は引けない。1枚だけ捨てたときは、その札を引ける'
        ])}`);
    },

    // 捨てられる形
    group: () => pic(`${tryGroup(['AS'], '1枚だけ', '')}${tryGroup(['7S', '7H'], '同じ数字', '')}${tryGroup(['4D', '5D', '6D'], 'ラン', '')}${tryGroup(['QS', 'KS', 'AS'], '', 'A は K の次に続かない')}${tryGroup(['4D', '5H', '6D'], '', 'マークが違う')}${tryGroup(['7S', '8S'], '', '2枚の連番はだめ')}`),

    // ジョーカー：どの札の代わりにもなる
    joker: () => pic(`${tryGroup(['5H', 'X1', '7H'], '6の代わり', '')}${tryGroup(['7S', 'X1'], 'ペア', '')}${tryGroup(['QH', 'KH', 'X1'], '余ると小さい側へ', '')}${caption(['ジョーカーは<b>0点</b>。手札に持っていても点が増えない'])}`),

    // ヤニブできる手札
    call: () => pic(`${tryCall(['2S', '3H', 'X1', 'AD', 'AC'])}${tryCall(['4S', '3H', 'X1', 'AD', 'KC'])}${caption([`番の初めに、手札の合計が<b>${YANIV_MAX}点以下</b>ならヤニブできる`])}`),

    // ヤニブが通る・アサフ
    assaf: () => {
        const winTotals = [5, 11, 18];
        const failTotals = [6, 4, 9];
        const rows = (totals, result) => totals.map((t, i) => `<span class="pic-line"><span class="pic-note">${i === 0 ? '宣言した人' : `相手${i}`}</span><span class="pic-pts">${t}点</span>${arrow}<span class="pic-pts">+${result.gains[i]}</span></span>`).join('');
        const win = scoreRound(winTotals, 0);
        const fail = scoreRound(failTotals, 0);
        return pic(`${block(`<span class="pic-stack">${rows(winTotals, win)}${okMark('ヤニブが通る')}</span>`, '宣言した人が、いちばん少ない')}${block(`<span class="pic-stack">${rows(failTotals, fail)}${ngMark('アサフ')}</span>`, `宣言した人は ${failTotals[0]}＋${ASSAF_PENALTY} 点`)}`);
    },

    // 50の倍数で半分
    half: () => {
        const cases = [[30, 20], [80, 20], [60, 15]];
        return pic(`${cases.map(([before, gain]) => {
            const added = before + gain;
            const after = halveScore(added);
            return block(`<span class="pic-line"><span class="pic-pts">${before}＋${gain}＝${added}</span>${after !== added ? okMark(`半分で ${after}点`) : ngMark('そのまま')}</span>`);
        }).join('')}${caption([`点を足して、ちょうど${HALVE_STEP}の倍数になると半分`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
