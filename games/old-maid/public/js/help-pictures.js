/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / pairs / draw / joker / arrange / end / jiji
 * そろうかどうかは、ゲームの判定（isPair・removePairs）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { JOKER, DECK, RANKS, isPair, removePairs, rankText } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const backs = (count, pick = -1, up = -1) => Array.from({ length: count }, (_, i) => backHtml({ cls: `${i === pick ? 'pic-pick' : ''} ${i === up ? 'pic-up' : ''}` }));

// 引いた札が、手札のどれかとそろうか
const pairedWith = (hand, card) => hand.find(c => isPair(c, card)) ?? null;

const SCENES = {
    // 目的：最後までババを持っていた人の負け
    goal: () => pic(`<div class="pic-card">${cardHtml(JOKER, { cls: 'pic-pick' })}${note('ババ')}</div>${caption(['手札を早くなくした人から、あがり', '最後まで<b>ババ</b>を持っていた人の負け'])}`),

    // はじめ：配られたら、同じ数字の2枚をすべて捨てる
    pairs: () => {
        const dealt = ['7S', 'QH', '3C', '7D', 'QC'];
        const { rest, pairs } = removePairs(dealt);
        return pic(`${row(dealt.map(c => cardHtml(c)), '配られた札', 'tight')}${arrow}${row(rest.map(c => cardHtml(c)), '残る')}${caption([`${pairs.map(p => rankText(p[0])).join('と')}は2枚そろったので捨てる`, 'スートは違っていてよい'])}`);
    },

    // 引く：前の人の札から1枚を選ぶ。そろえば捨て、そろわなければ手札に加える
    draw: () => {
        const hand = ['5H', '9C', 'KD'];
        const hit = '9S';
        const miss = '2D';
        return pic(`${row(backs(4, 2), '前の人の札')}${arrow}<div class="pic-card">${cardHtml(hit)}${mark(Boolean(pairedWith(hand, hit)), `${rankText(hit)}がそろう`)}</div><div class="pic-card">${cardHtml(miss)}${mark(Boolean(pairedWith(hand, miss)), '手札に加える')}</div>${caption([`手札が ${hand.map(rankText).join('・')} のとき`, '裏向きのまま、場所を選んで引く'])}`);
    },

    // ジョーカーは、どの札ともそろわない
    joker: () => {
        const hand = ['5H', '9C'];
        const ok = hand.some(c => isPair(c, JOKER));
        return pic(`${row([...hand.map(c => cardHtml(c)), cardHtml(JOKER, { cls: 'pic-pick' })], '', 'tight')}${mark(ok, 'そろわない')}${caption(['ババは捨てられない', 'だれかに引いてもらうしかない'])}`);
    },

    // 並べる：並べ替えて、1枚だけ飛び出させることもできる
    arrange: () => pic(`${row(backs(5, -1, 3), '相手から見える並び')}${caption(['並べ替えて、ババの場所を変える', '飛び出した1枚は、ババか、おとりか'])}`),

    // あがり：手札がなくなった人から抜け、最後の1人が負け
    end: () => {
        const places = ['1位', '2位', '3位'];
        return pic(`${places.map(p => `<div class="pic-card"><span class="pic-score best">${p}</span>${note('あがり')}</div>`).join('')}<div class="pic-card">${cardHtml(JOKER)}${note('負け')}</div>${caption(['手札がなくなった順に、あがり', '最後の1人になったら終わり'])}`);
    },

    // ジジ抜き：1枚を伏せて抜くので、同じ数字が3枚になり、1枚が残る
    jiji: () => {
        const rank = '8';
        const same = DECK.filter(c => c[0] === rank);
        const hidden = same[0];
        const left = same.slice(1);
        const { rest } = removePairs(left);
        return pic(`<div class="pic-card">${backHtml()}${note('伏せて抜く')}</div>${arrow}${row(left.map(c => cardHtml(c, { cls: rest.includes(c) ? 'pic-pick' : '' })), `${rankText(hidden)}は${left.length}枚`, 'tight')}${caption([`${RANKS.length}の数字のうち、1つだけ ${left.length}枚になる`, `2枚はそろい、残る${rest.length}枚が<b>ジジ</b>`])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
