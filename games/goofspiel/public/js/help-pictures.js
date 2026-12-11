/**
 * 遊び方の図：画面と同じ札・数の並び（art.js）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / bid / spend / carry / read
 * 勝ち負けと持ち越しは、ゲームと同じ判定（Game の resolve）の結果から決める
 */

import { cardHtml, backHtml, numberStripHtml } from './art.js';
import Game, { labelOf, ROUNDS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (kind, text) => `<span class="pic-mark ${kind}">${text}</span>`;

// 1回の勝負を、ゲームと同じ決め方で行う（見本の賞品と出した札から、勝者を出す）
function duel(prize, bids, pot = 0) {
    const game = new Game(bids.map((_, i) => ({ name: `P${i + 1}` })), { seed: 1 });
    game.prizes[0] = prize;
    game.pot = pot;
    bids.forEach((card, seat) => game.applyCommand(seat, { type: 'bid', card }));
    return game.history[0];
}

const SCENES = {
    // 目的：賞品と、いちばん大きい札
    goal: () => {
        const r = duel(9, [12, 5]);
        return pic(`${row([cardHtml(9, { cls: 'pic-big' })], '賞品 9点')}${arrow}${row(r.bids.map((v, i) => cardHtml(v, { seat: i, cls: r.winner === i ? 'pic-pick' : 'pic-ng' })), '大きい札が取る')}${mark('ok', `${labelOf(r.bids[r.winner])}の人が ${r.gained}点`)}`);
    },

    // 札を出す：伏せて同時に出して、いっせいに開く
    bid: () => {
        const r = duel(6, [8, 3, 10]);
        return pic(`${row([cardHtml(6)], '賞品')}${arrow}${row([backHtml(), backHtml(), backHtml()], '伏せて同時に')}${arrow}${row(r.bids.map((v, i) => cardHtml(v, { seat: i, cls: r.winner === i ? 'pic-pick' : 'pic-ng' })), 'いっせいに開く')}${caption(['出した札の<b>数の大きさ</b>だけを比べる', '札の数は、点には関係しない'])}`);
    },

    // 使った札は戻らない：13回で、手札がなくなる
    spend: () => pic(`${row([numberStripHtml(Array.from({ length: ROUNDS }, (_, i) => i + 1), { mini: true })], '最初の手札')}${arrow}${row([numberStripHtml([1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12], { mini: true })], '7と13を出したあと')}${caption(['出した札は<b>戻らない</b>', '13回で、手札がちょうど尽きる'])}`),

    // 重なったら持ち越し：いちばん大きい札が重なる
    carry: () => {
        const first = duel(5, [9, 9]);
        const second = duel(8, [11, 4], first.stake);
        return pic(`${row([cardHtml(5)], '賞品 5')}${arrow}${row(first.bids.map((v, i) => cardHtml(v, { seat: i, cls: 'pic-ng' })), '同じ最大の札')}${mark('tie', '持ち越し')}
            ${row([cardHtml(8)], `次の賞品 8 + ${first.stake}`)}${arrow}${row(second.bids.map((v, i) => cardHtml(v, { seat: i, cls: second.winner === i ? 'pic-pick' : 'pic-ng' })))}${mark('ok', `${second.gained}点をまとめて獲得`)}`);
    },

    // 読み合い：相手の手札と、まだ出ていない賞品
    read: () => pic(`${row([numberStripHtml([3, 6, 7, 9, 11, 13], { mini: true })], '相手の手札（見える）')}${row([numberStripHtml([2, 5, 8, 10, 12], { mini: true })], 'まだ出ていない賞品')}${caption(['大きい賞品の前に、相手の<b>大きい札</b>が残っているか', '残りの賞品の価値は、相手も見ている'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
