/**
 * 遊び方の図：画面と同じトランプ・列・盤（art.js の cardHtml・pileHtml・boardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / layout / turn / build / empty / king / join / score
 */

import { cardHtml, backHtml, pileHtml, boardHtml } from './art.js';
import { HAND_SIZE, cardPoints } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const pile = (cards, slot, text = '', cls = '') => `<div class="pic-card">${pileHtml(cards, slot, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ngMark = (text) => `<span class="pic-mark ng">✕ ${text}</span>`;
const score = (value, text = '', best = false) => `<div class="pic-card"><span class="pic-score ${best ? 'best' : ''}">${value}</span>${note(text)}</div>`;

const empty = () => Array.from({ length: 8 }, () => []);

const SCENES = {
    // 目的：手札を先になくした人の勝ち
    goal: () => pic(`${score(`${HAND_SIZE}枚`, 'はじめの手札')}${arrow}${score('0枚', '出し切った！', true)}${caption(['<b>手札を先になくした人</b>の勝ち'])}`),

    // 場：辺の4列に1枚ずつ。角は空き
    layout: () => {
        const piles = empty();
        ['8S', '5H', 'JD', '3C'].forEach((c, i) => { piles[i] = [c]; });
        return pic(`<div class="board mini">${boardHtml(piles, { center: `<div class="deck">${backHtml('deck-card')}<span class="deck-label">山札</span></div>` })}</div>${caption(['辺（北・東・南・西）の4列に<b>1枚ずつ</b>', '斜めの角4つは空き。<b>K だけ</b>置ける'])}`);
    },

    // 番：引く → 出す → 終える
    turn: () => pic(`<div class="pic-card"><span class="pic-row">${backHtml()}</span>${note('1 山札から1枚')}</div>${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('4D')}${cardHtml('9C')}${cardHtml('QH')}</span>${note('2 出せる札を出す')}</div>${arrow}<div class="pic-card"><span class="pic-chip">✓</span>${note('3 番を終える')}</div>`),

    // 列に置く：色が違い、1つ小さい
    build: () => pic(`${card('8S', '列の一番下')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('7H', { cls: 'pic-win' })}${cardHtml('7D', { cls: 'pic-win' })}${cardHtml('7S', { cls: 'pic-ng' })}${cardHtml('6H', { cls: 'pic-ng' })}</span>${ngMark('黒の7・数字違いは置けない')}</div>${caption(['色（赤・黒）が違い、<b>1つ小さい</b>札を続ける'])}`),

    // 辺の空き：K 以外ならどの札でも
    empty: () => pic(`${pile([], 0, '空いた辺')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('9C', { cls: 'pic-win' })}${cardHtml('QD', { cls: 'pic-win' })}${cardHtml('KS', { cls: 'pic-ng' })}</span>${ngMark('K は置けない')}</div>${caption(['辺が空いたら、<b>K 以外ならどの札</b>でも置いて新しい列にできる'])}`),

    // K は角へ
    king: () => pic(`${pile([], 4, '空いた角')}${arrow}${card('KS', 'K を置く', 'pic-win')}${arrow}${pile(['KS', 'QH', 'JS', 'TD'], 4, '下へ続ける')}${caption(['K は<b>空いている角にだけ</b>置ける', '角の列は K から下へ続く'])}`),

    // 列をつなぐ：土台の札が、動かし先の一番下に続けられるとき
    join: () => pic(`${pile(['JS', 'TH'], 0, '動かす列')}${pile(['QD'], 1, '動かし先')}${arrow}${pile([], 0, '空いた')}${pile(['QD', 'JS', 'TH'], 1, 'つながった')}${caption(['列の一番上の J♠ は、Q♦ に続けられる（色が違い、1つ小さい）', '列ごと動かせて、辺が空く'])}`),

    // 得点：残りの札の点数
    score: () => pic(`${score(cardPoints('AS'), 'A')}${score('2〜10', '数字')}${score(cardPoints('JS'), 'J')}${score(cardPoints('QS'), 'Q')}${score(cardPoints('KS'), 'K', true)}${caption(['勝った人は、<b>ほかの人の残りの札の点数</b>が得点になる'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
