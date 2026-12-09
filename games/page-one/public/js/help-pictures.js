/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / follow / draw / trick / joker / declare / score
 */

import { cardHtml } from './art.js';
import { HAND_SIZE, PENALTY_CARDS, pointsOf, trickWinner } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngNote = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const ngCard = (c, text) => `<div class="pic-card">${cardHtml(c, { cls: 'pic-ng' })}${ngNote(text)}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(c => cardHtml(c, { cls })).join('')}</span>`;

const SCENES = {
    // 目的：最初の手札を、出し切る
    goal: () => pic(`<div class="pic-card">${row(['3C', '9D', 'KS', 'AH'])}${note(`${HAND_SIZE}枚で始める`)}</div><div class="pic-card"><span class="pic-score best">0</span>${note('なくした人の勝ち')}</div>${caption(['手札を先になくした人が、そのラウンドの勝ち'])}`),

    // 出す：親が出したのと同じスートを出す
    follow: () => pic(`${card('7C', '親の札')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('3C')}${cardHtml('9C')}${cardHtml('KH', { cls: 'pic-ng' })}</span>${ngNote('ハートは出せない')}</div>${caption(['親と同じスート（クラブ）を出す'])}`),

    // 引く：出せる札が出るまで山札から引き、出せる札が出たらそのまま出す
    draw: () => pic(`${card('7C', '親の札')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('KH', { cls: 'pic-ng' })}${cardHtml('2D', { cls: 'pic-ng' })}</span>${note('クラブがない')}</div>${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('5S', { cls: 'pic-ng' })}${cardHtml('JC')}</span>${note('山札から引く')}</div>${caption(['出せる札が出るまで引く', '出たら、それを出す'])}`),

    // 勝ち札：一番強い札を出した人が場を取り、次の親になる
    trick: () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: 'JC' }, { seat: 2, card: '3C' }, { seat: 3, card: 'AD' }];
        const win = trickWinner(trick.slice(0, 3));
        return pic(`${trick.slice(0, 3).map((t, i) => card(t.card, `${i + 1}番目${t.seat === win ? '（一番強い）' : ''}`, t.seat === win ? 'pic-win' : '')).join('')}${caption(['クラブで一番高い J を出した人が、場を取って次の親になる', 'A が一番強く、2 が一番弱い'])}`);
    },

    // ジョーカー：いつでも出せて、一番強い
    joker: () => pic(`${card('7C', '親の札')}${arrow}${card('JK', 'いつでも出せる', 'pic-win')}${caption(['ジョーカーは一番強い。持っていれば、引かずに出せる', '親がジョーカーを出したら、ほかの人は何を出してもよい'])}`),

    // 宣言：残り1枚になる札と、最後の札を出すときに宣言する。忘れたら山札から引く
    declare: () => pic(`<div class="pic-card">${row(['4H', '9S'])}${note('2枚から1枚出す')}</div>${arrow}<div class="pic-card"><span class="pic-call">ページワン</span>${note('残りが1枚')}</div>${arrow}<div class="pic-card"><span class="pic-call stop">ストップ</span>${note('最後の1枚を出す')}</div>${caption([`宣言を忘れたら、山札から${PENALTY_CARDS}枚引く`])}`),

    // 点：残った手札の点を足す。合計が少ない人の勝ち
    score: () => {
        const list = ['AS', '7D', 'QH', 'JK'];
        return pic(`<div class="pic-card">${row(list)}${note(list.map(c => pointsOf(c)).join('＋'))}</div>${arrow}<div class="pic-card"><span class="pic-score">${list.reduce((s, c) => s + pointsOf(c), 0)}</span>${note('残った手札の点')}</div>${caption(['A は1点、2〜10 はその数、J=11・Q=12・K=13、ジョーカーは15点', '合計が一番少ない人の勝ち'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
