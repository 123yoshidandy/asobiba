/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / match / wild / draw / points
 * 出せるかどうかは、ゲームの判定（isPlayable）で決める
 */

import { cardHtml, backHtml, suitIcon, SUIT_NAMES } from './art.js';
import { isPlayable, suitOf, pointsOf, rankOf } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const suitChip = (suit) => `<span class="pic-suit">${suitIcon(suit)}<b>${SUIT_NAMES[suit]}</b></span>`;
const one = (card, text, cls = '') => `<div class="pic-card">${cardHtml(card, { cls })}${text}</div>`;

const SCENES = {
    // 目的：手札を最初になくした人の勝ち。残った札は点
    goal: () => pic(`<div class="pic-card"><span class="pic-empty" aria-hidden="true"></span>${note('手札 0枚')}</div>${arrow}<div class="pic-card"><span class="pic-score best">勝ち</span>${note('この局')}</div>${caption(['最初に手札をなくした人が、その局の勝ち', '負けた人は、残った札が点（少ないほどよい）'])}`),

    // 出す札：場の札と同じスートか同じ数字
    match: () => {
        const top = '7H';
        const cards = [['KH', '同じスート'], ['7S', '同じ数字'], ['2C', '出せない']];
        return pic(`${one(top, note('場の札'))}${arrow}${cards.map(([card, text]) => one(card, mark(isPlayable(card, top, suitOf(top)), text), isPlayable(card, top, suitOf(top)) ? 'pic-pick' : 'pic-ng')).join('')}${caption(['スートか数字が同じなら出せる'])}`);
    },

    // 8：いつでも出せて、次のスートを決める
    wild: () => {
        const top = '5D';
        return pic(`${one(top, note('場の札'))}${arrow}${one('8C', mark(isPlayable('8C', top, suitOf(top)), 'いつでも'), 'pic-pick')}${arrow}<div class="pic-card">${suitChip('H')}${note('次のスート')}</div>${caption(['8を出したら、次のスートを決める', '次の人は、そのスートか8を出す'])}`);
    },

    // 引く：山札から1枚（出せる札があっても引ける）。出せれば出してよく、出せなければ次の人
    draw: () => {
        const top = '9S';
        const hand = ['2H', '6D', 'JC'];
        const hit = '4S';
        const miss = 'QD';
        return pic(`${one(top, note('場の札'))}${row(hand.map(c => cardHtml(c, { cls: 'pic-ng' })), `手札：${hand.every(c => !isPlayable(c, top, suitOf(top))) ? '出せない' : ''}`, 'tight')}${arrow}<div class="pic-card">${backHtml()}${note('山札から1枚')}</div>${one(hit, mark(isPlayable(hit, top, suitOf(top)), '出せる'), 'pic-pick')}${one(miss, mark(isPlayable(miss, top, suitOf(top)), '次の人へ'), 'pic-ng')}${caption(['出せる札がなければ、山札から1枚引く', '出せる札があっても、引いて温存できる（1番に1回）'])}`);
    },

    // 得点：手札に残った札の点
    points: () => {
        const cards = ['AS', '7H', 'KD', '8C'];
        return pic(`${cards.map(card => one(card, note(`${pointsOf(card)}点`), rankOf(card) === '8' ? 'pic-pick' : '')).join('')}${caption(['A は1点、2〜9はその数', '10・J・Q・K は10点', '<b>8は50点</b>。持ったまま負けると痛い'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
