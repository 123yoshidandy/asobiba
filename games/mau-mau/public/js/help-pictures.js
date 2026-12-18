/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / match / draw / seven / rest / wild / mau / points
 * 出せるかどうかは、ゲームの判定（isPlayable）で決める
 */

import { cardHtml, backHtml, suitIcon, SUIT_NAMES } from './art.js';
import { isPlayable, suitOf, pointsOf } from './game.js';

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
        const top = 'QH';
        const cards = [['KH', '同じスート'], ['QS', '同じ数字'], ['2C', '出せない']];
        return pic(`${one(top, note('場の札'))}${arrow}${cards.map(([card, text]) => one(card, mark(isPlayable(card, top, suitOf(top)), text), isPlayable(card, top, suitOf(top)) ? 'pic-pick' : 'pic-ng')).join('')}${caption(['スートか数字が同じなら出せる'])}`);
    },

    // 引く：出せる札がなければ山札から1枚。出せれば出してよく、出せなければ次の人
    draw: () => {
        const top = '9S';
        const hand = ['2H', '6D', 'QC'];
        const hit = '4S';
        const miss = 'KD';
        return pic(`${one(top, note('場の札'))}${row(hand.map(c => cardHtml(c, { cls: 'pic-ng' })), `手札：${hand.every(c => !isPlayable(c, top, suitOf(top))) ? '出せない' : ''}`, 'tight')}${arrow}<div class="pic-card">${backHtml()}${note('山札から1枚')}</div>${one(hit, mark(isPlayable(hit, top, suitOf(top)), '出せる'), 'pic-pick')}${one(miss, mark(isPlayable(miss, top, suitOf(top)), '次の人へ'), 'pic-ng')}${caption(['出せる札がなければ、山札から1枚引く'])}`);
    },

    // 7：次の人は2枚引く。7を重ねて返せる
    seven: () => pic(`${one('7S', note('あなた'))}${arrow}${one('7D', note('返す（+4）'), 'pic-pick')}${arrow}<div class="pic-card"><span class="pic-row tight">${backHtml()}${backHtml()}${backHtml()}${backHtml()}</span>${note('返せない人が4枚引く')}</div>${caption(['7を出すと、次の人は2枚引く', '7を持っていれば、重ねて返せる（4枚、6枚…）', '重なっているときは、7以外は出せない'])}`),

    // 休み札：次の人は1回休み
    rest: () => pic(`${one('8C', note('あなたが出す'))}${arrow}<div class="pic-card"><span class="pic-score">CPU1</span>${mark(false, '1回休み')}</div>${arrow}<div class="pic-card"><span class="pic-score best">CPU2</span>${note('の番')}</div>${caption(['休み札を出すと、次の人は1回休み', '（休み札は8。「ルールを変える」でAにもできる）'])}`),

    // J：いつでも出せて、次のスートを決める
    wild: () => {
        const top = '5D';
        return pic(`${one(top, note('場の札'))}${arrow}${one('JC', mark(isPlayable('JC', top, suitOf(top)), 'いつでも'), 'pic-pick')}${arrow}<div class="pic-card">${suitChip('H')}${note('次のスート')}</div>${caption(['Jを出したら、次のスートを決める', '次の人は、そのスートかJを出す'])}`);
    },

    // マウ：手札が1枚になるときに宣言。忘れると指摘されて2枚引く
    mau: () => pic(`${row(['4H', '9S'].map(c => cardHtml(c)), '手札 2枚')}${arrow}<div class="pic-card"><span class="pic-score best">マウ！</span>${note('先に押す')}</div>${arrow}${one('9S', note('出す → 残り1枚'), 'pic-pick')}${caption(['手札が1枚になるときは「マウ！」', '忘れて、次の人に指摘されたら<b>2枚引く</b>'])}`),

    // 得点：手札に残った札の点
    points: () => {
        const cards = ['AS', '7H', 'KD', 'JC'];
        return pic(`${cards.map(card => one(card, note(`${pointsOf(card)}点`), card[0] === 'J' ? 'pic-pick' : '')).join('')}${caption(['Aは11点、2〜9はその数', '10・Q・Kは10点', '<b>Jは20点</b>。持ったまま負けると痛い'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
