/**
 * 遊び方の図：画面と同じカード（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、[data-pic] の中に renderHelpPictures(root) で描く
 * 特別な札の効果は、わかりにくい不死鳥と犬だけ
 *   場面：phoenix / dog / exchange / combos / beat / bomb / score
 */

import { cardHtml } from './art.js';
import { MAHJONG, DOG, PHOENIX, DRAGON, cardOf, cardPoints } from './cards.js';

const JADE = 0, SWORD = 1, PAGODA = 2, STAR = 3;
const J = 11, K = 13, A = 14;

const card = (c, extra = '') => cardHtml(c, { cls: extra });
const cards = (list, extra = '') => list.map(c => card(c, extra)).join('');
// カードの組と、その下の注記
const group = (body, note = '', extra = '') => `<div class="pic-group${extra ? ` ${extra}` : ''}"><div class="pic-cards">${body}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-tag ng">✕</span>';
const pts = (c) => { const p = cardPoints(c); return `${p > 0 ? '' : '−'}${Math.abs(p)}点`; };

const SCENES = {
    // 不死鳥：1枚出しなら直前の札の0.5上。組の中では好きな数の代わり
    phoenix: () => row(`${group(card(cardOf(STAR, K)), '場')}${arrow}${group(card(PHOENIX, 'pic-new'), 'Kの0.5上')}${group(`${cards([cardOf(JADE, 7), cardOf(SWORD, 7)])}${card(PHOENIX, 'pic-new')}`, '7の3枚組')}${caption([`${ng} 竜には勝てない`])}`),

    // 犬：最初に1枚だけで出し、味方に出す番を渡す
    dog: () => row(`${group(card(DOG, 'pic-new'), 'あなた')}${arrow}${group(card(cardOf(JADE, 9)), '味方が出す')}${caption(['最初に1枚だけで出す', '次は味方が好きな組を出す'])}`),

    // 交換：左・味方・右に1枚ずつ渡す
    exchange: () => row(`${group(card(cardOf(PAGODA, 3)), '左へ')}${group(card(cardOf(JADE, A)), '味方へ')}${group(card(cardOf(SWORD, 4)), '右へ')}${caption(['手札から1人1枚ずつ渡し、', '3人から1枚ずつもらう'])}`),

    // 出せる組の形
    combos: () => row(`<div class="pic-groups">${[
        group(cards([cardOf(JADE, 6), cardOf(STAR, 6)]), 'ペア'),
        group(cards([cardOf(JADE, 3), cardOf(STAR, 3), cardOf(SWORD, 4), cardOf(PAGODA, 4)]), '連続したペア'),
        group(cards([cardOf(JADE, 9), cardOf(SWORD, 9), cardOf(STAR, 9)]), '3枚組'),
        group(cards([cardOf(JADE, 8), cardOf(SWORD, 8), cardOf(PAGODA, 8), cardOf(STAR, 2), cardOf(JADE, 2)]), 'フルハウス'),
        group(cards([MAHJONG, cardOf(SWORD, 2), cardOf(STAR, 3), cardOf(JADE, 4), cardOf(PAGODA, 5)]), '階段（5枚以上）')
    ].join('')}</div>`, 'pic-small'),

    // 前の人と同じ形の強い組を出す
    beat: () => row(`${group(cards([cardOf(JADE, 7), cardOf(SWORD, 7)]), '場')}${arrow}${group(cards([cardOf(PAGODA, 10), cardOf(STAR, 10)], 'pic-new'), '強いペア')}${group(cards([cardOf(JADE, J), cardOf(SWORD, J), cardOf(STAR, J)], 'pic-ng'), `${ng} 形が違う`)}`, 'pic-small'),

    // 爆弾：同じ数の4枚・同じ色の5枚以上の階段
    bomb: () => row(`${group(cards([cardOf(JADE, 5), cardOf(SWORD, 5), cardOf(PAGODA, 5), cardOf(STAR, 5)]), '同じ数の4枚')}${group(cards([8, 9, 10, 11, 12].map(r => cardOf(PAGODA, r))), '同じ色の階段')}${caption(['番でなくても出せる（より強い爆弾には負ける）'])}`, 'pic-small'),

    // 札の点
    score: () => row(`${[cardOf(STAR, 5), cardOf(JADE, 10), cardOf(SWORD, K), DRAGON, PHOENIX].map(c => group(card(c), pts(c))).join('')}${caption(['ほかの札は0点'])}`)
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
