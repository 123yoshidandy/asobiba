/**
 * 遊び方の図：画面と同じカード（cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 出せる・出せないの印は、ルールの判定（fits）から出す
 *   場面：board / play / wrap / ng / speed / win / joker / choose
 */

import { cardHtml, backHtml } from './art.js';
import { fits, cardRank, RANK_LABELS, SLOTS, JOKER_BLACK, JOKER_RED } from './game.js';

// スート（0 スペード・1 クラブ・2 ハート・3 ダイヤ）と数字から、カードの番号を引く
const cardOf = (suit, rank) => suit * 13 + rank - 1;
const rankOf = card => RANK_LABELS[cardRank(card) - 1];
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const row = (body) => `<div class="pic">${body}</div>`;
const cards = (list) => `<div class="pic-row">${list.join('')}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

// 台札 top に、場札 list のそれぞれが出せるか
const example = (top, list) => `${unit(cardHtml(top), '台札')}${arrow}${cards(list.map(card => {
    const ok = fits(card, top);
    return unit(cardHtml(card, ok ? 'pic-hit' : 'pic-dim'), mark(ok, ok ? '出せる' : '出せない'));
}))}`;

const SCENES = {
    // 画面の見方：上に相手の場札、真ん中に台札2か所と山札、下に自分の場札
    board: () => {
        const opp = [cardOf(0, 9), cardOf(1, 3), cardOf(0, 12), cardOf(1, 6)];
        const mine = [cardOf(2, 5), cardOf(3, 8), cardOf(2, 1), cardOf(3, 11)];
        return row(`<div class="pic-stack">${cards(opp.map(c => cardHtml(c)))}${cards([backHtml(), cardHtml(cardOf(1, 7)), cardHtml(cardOf(2, 2)), backHtml()])}${cards(mine.map(c => cardHtml(c)))}</div>${caption([
            `上：相手の場札（${SLOTS}枚）`, '真ん中：台札2か所と、両わきに山札', `下：自分の場札（${SLOTS}枚）`
        ])}`);
    },

    // 1つ違いなら出せる
    play: () => {
        const top = cardOf(0, 7);
        return row(`${example(top, [cardOf(2, 6), cardOf(3, 8)])}${caption([`${rankOf(top)} の上には、1つ違いの ${RANK_LABELS[5]} か ${RANK_LABELS[7]}`])}`);
    },

    // K と A はつながる
    wrap: () => row(`${example(cardOf(1, 13), [cardOf(2, 1), cardOf(3, 12)])}${caption(['K の上には、A か Q'])}`),

    // 同じ数字や、2つ以上離れた数字は出せない
    ng: () => row(`${example(cardOf(0, 7), [cardOf(2, 7), cardOf(3, 9), cardOf(2, 4)])}`),

    // どちらも出せないとき、2人同時に山札から台札へ
    speed: () => row(`${unit(backHtml(), '相手の山札')}${arrow}${cards([cardHtml(cardOf(1, 10)), cardHtml(cardOf(3, 4))])}<span class="pic-arrow" aria-hidden="true">←</span>${unit(backHtml(), '自分の山札')}${caption(['2人同時に1枚ずつ', '新しい台札で続ける'])}`),

    // 先に山札と場札をなくした人の勝ち
    win: () => row(`${unit('<div class="pic-none"></div>', '山札なし')}${unit(cards(Array.from({ length: SLOTS }, () => '<div class="pic-none"></div>')), '場札なし')}${arrow}${mark(true, '勝ち')}`),

    // ジョーカーは何にでも出せ、何でも受ける
    joker: () => row(`${example(cardOf(0, 7), [JOKER_RED])}`) + row(`${example(JOKER_BLACK, [cardOf(2, 2), cardOf(3, 11)])}`),

    // どちらの台札にも出せるときは、台札を押して選ぶ
    choose: () => {
        const left = cardOf(0, 5);
        const right = cardOf(1, 7);
        const mine = cardOf(2, 6);
        const both = fits(mine, left) && fits(mine, right);
        return row(`${unit(cards([cardHtml(left, 'pic-hit'), cardHtml(right, 'pic-hit')]), '台札')}${unit(cardHtml(mine), '場札')}${caption([
            `${rankOf(mine)} は ${rankOf(left)} にも ${rankOf(right)} にも${both ? '出せる' : '出せない'}`, '出したい台札を押す'
        ])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
