/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / ring / flip / match / hand / end
 * そろうかどうかは、ゲームの判定（matches）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { matches, rankText } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, yes, no) => `<span class="pic-mark ${ok ? 'ng' : 'ok'}">${ok ? yes : no}</span>`;
const backs = (count, pick = -1) => Array.from({ length: count }, (_, i) => backHtml({ cls: i === pick ? 'pic-pick' : '' }));
const score = (count, best) => `<span class="pic-score ${best ? 'best' : ''}">${count}枚</span>`;

// 小さな輪（伏せた札を円に並べる）
const miniRing = (count) => `<span class="pic-ring">${Array.from({ length: count }, (_, i) => {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
    const style = `--cw:15px;--ch:21px;position:absolute;left:${(50 + 40 * Math.cos(angle)).toFixed(1)}%;top:${(50 + 38 * Math.sin(angle)).toFixed(1)}%;transform:translate(-50%,-50%) rotate(${(angle * 180 / Math.PI + 90).toFixed(0)}deg)`;
    return backHtml({ attrs: `style="${style}"` });
}).join('')}</span>`;

// めくった札を場の一番上（top）に出したとき、そろうか
const verdict = (top, card) => mark(matches(top, card), 'そろう（引き取る）', 'そろわない');

const SCENES = {
    // 目的：最後に手元の札がいちばん少ない人が勝ち
    goal: () => pic(`<div class="pic-card">${score(2, true)}${note('勝ち')}</div><div class="pic-card">${score(5, false)}${note('')}</div><div class="pic-card">${score(8, false)}${note('')}</div>${caption(['最後に手元の札が<b>いちばん少ない</b>人の勝ち', '札を引き取るほど、手元が増える'])}`),

    // はじめ：伏せた札を輪に並べる
    ring: () => pic(`<div class="pic-card">${miniRing(14)}${note('輪（本当は52枚）')}</div>${caption(['ジョーカーなしの52枚を、伏せて輪に並べる', '中身は、めくるまで分からない'])}`),

    // めくる：輪から1枚を選び、場の真ん中へ
    flip: () => pic(`${row(backs(5, 2), '輪から1枚')}${arrow}<div class="pic-card">${cardHtml('9D')}${note('場に出す')}</div>${caption(['順に1枚ずつめくって、場に重ねる'])}`),

    // そろったら、場を引き取る
    match: () => {
        const top = '7H';
        const cases = [['7S', '同じ数字'], ['KH', '同じマーク'], ['2C', '']];
        return pic(`<div class="pic-card">${cardHtml(top)}${note('場の一番上')}</div>${cases.map(([card, text]) => `<div class="pic-card">${cardHtml(card)}${verdict(top, card)}${note(text)}</div>`).join('')}${caption(['同じ<b>マーク</b>か同じ<b>数字</b>なら、場の札をすべて引き取る'])}`);
    },

    // 手元の札：そろわない札を出せば減らせる
    hand: () => {
        const top = '9H';
        const hand = ['4S', '9D', 'QC'];
        return pic(`<div class="pic-card">${cardHtml(top)}${note('場の一番上')}</div>${arrow}${row(hand.map(c => cardHtml(c)), '手元の札', 'tight')}<div class="pic-card">${hand.map(c => `<span class="pic-line">${rankText(c)}：${verdict(top, c)}</span>`).join('')}</div>${caption(['めくる代わりに、手元の札を出せる', 'そろわない札なら、手元が減る'])}`);
    },

    // 終わり：輪がなくなったら、手元がいちばん少ない人の勝ち
    end: () => pic(`<div class="pic-card">${score(2, true)}${note('1位')}</div><div class="pic-card">${score(4, false)}${note('2位')}</div><div class="pic-card">${score(7, false)}${note('3位')}</div>${caption(['輪の札がなくなったら終わり', '場に残った札は数えない'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
