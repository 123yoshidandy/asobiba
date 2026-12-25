/**
 * 遊び方の図。ゲームの画面と同じ札（art.js）で、小さな場面を描く
 * 重ねられるか・まとめて動かせる枚数は、ルールの関数（game.js の stacksOn・maxMovable）から出す
 *
 * 場面：goal（組札の重ね方）・layout（フリーセルと組札の場所）・stack（列の重ね方）・cell（フリーセルに置く）
 *       eight（エイト・オフの空いた列）
 *       run（まとめて動かす）・limit（まとめて動かせる枚数の表）・auto（自動で上がる札）
 */

import { cardOf, suitOf, rankOf, stacksOn, maxMovable, CELLS, COLUMNS, SUITS } from './game.js';
import { cardHtml, suitIcon, rankLabel } from './art.js';

const SPADE = 0;
const HEART = 1;
const DIAMOND = 2;
const CLUB = 3;

const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pile = (cards, on = []) => `<div class="pic-pile">${cards.map(card => cardHtml(card, { cls: on.includes(card) ? 'pic-on' : '' })).join('')}</div>`;
const slot = (inner = '', cls = '') => `<span class="pic-slot ${cls}">${inner}</span>`;
const noted = (html, note) => `<div class="pic-card">${html}<span class="pic-note">${note}</span></div>`;

// 空きのフリーセルが cells 個、空きの列が columns 個のときに、まとめて動かせる枚数（札のある列へ動かすとき）
const movable = (cells, columns) => maxMovable({
    cells: Array.from({ length: CELLS }, (_, i) => (i < cells ? -1 : 0)),
    cols: Array.from({ length: COLUMNS }, (_, i) => (i < columns ? [] : [0]))
});

const SCENES = {
    goal: () => `<div class="pic-row">${[0, 1, 2].map(rank => cardHtml(cardOf(HEART, rank))).join('')}</div>
        <span class="pic-note">…</span>${cardHtml(cardOf(HEART, 12))}
        <div class="pic-cap">同じスートを、<b>A から K まで</b>順に重ねます。4つのスートがそろえば上がりです。</div>`,

    layout: () => `${noted(`<div class="pic-row">${Array.from({ length: CELLS }, () => slot('', 'solid')).join('')}</div>`, 'フリーセル')}
        ${noted(`<div class="pic-row">${Array.from({ length: SUITS }, (_, suit) => slot(suitIcon(suit), 'solid')).join('')}</div>`, '組札')}
        <div class="pic-cap">上の段の左がフリーセル、右が組札です。その下に8つの列が並びます。</div>`,

    stack: () => {
        const below = cardOf(SPADE, 7);
        const tries = [cardOf(HEART, 6), cardOf(CLUB, 6), cardOf(DIAMOND, 5)];
        const mark = (card) => (stacksOn(card, below) ? '<span class="pic-mark ok">○ 重ねられる</span>' : '<span class="pic-mark ng">✕ 重ねられない</span>');
        const reason = (card) => (stacksOn(card, below) ? '' : rankOf(card) + 1 !== rankOf(below) ? '（1つ小さくない）' : '（同じ色）');
        return `${noted(cardHtml(below), '列の札')}
            <div class="pic-cap">${tries.map(card => `${suitName(card)} ${mark(card)}${reason(card)}`).join('<br>')}</div>`;
    },

    eight: () => {
        const king = cardOf(SPADE, 12);
        const queen = cardOf(HEART, 11);
        return `${noted(cardHtml(king), '<span class="pic-mark ok">○ 置ける</span>')}${noted(cardHtml(queen), '<span class="pic-mark ng">✕ 置けない</span>')}${arrow}${noted(slot('', 'solid'), '空いた列')}
            <div class="pic-cap">エイト・オフの空いた列には、<b>K（と、その上に重なった札）</b>だけを置けます。</div>`;
    },

    cell: () => `${pile([cardOf(DIAMOND, 9), cardOf(CLUB, 3)], [cardOf(CLUB, 3)])}${arrow}${noted(slot('', 'solid'), 'フリーセル')}
        <div class="pic-cap">邪魔な札を、いったんフリーセルへ。下の札が動かせるようになります。</div>`,

    run: () => {
        const cards = [cardOf(CLUB, 8), cardOf(HEART, 7), cardOf(SPADE, 6)];
        return `${pile(cards, cards)}${arrow}${pile([cardOf(DIAMOND, 9)])}
            <div class="pic-cap">${cards.length}枚をまとめて動かすには、空きのフリーセルが<b>${cards.length - 1}つ</b>要ります（空きの列がないとき）。</div>`;
    },

    limit: () => {
        const columns = [0, 1, 2];
        const cells = Array.from({ length: CELLS + 1 }, (_, i) => i);
        return `<table class="pic-table">
            <tr><th>空きのフリーセル</th>${cells.map(n => `<th>${n}</th>`).join('')}</tr>
            ${columns.map(c => `<tr><th>空きの列 ${c}</th>${cells.map(n => `<td>${movable(n, c)}枚</td>`).join('')}</tr>`).join('')}
        </table>`;
    },

    auto: () => `${noted(`<div class="pic-row">${cardHtml(cardOf(HEART, 1))}${cardHtml(cardOf(DIAMOND, 1))}</div>`, '組札の赤')}
        ${arrow}${noted(cardHtml(cardOf(SPADE, 2), { cls: 'pic-on' }), '自動で上がる')}
        <div class="pic-cap">赤の ${rankLabel(cardOf(HEART, 1))} が2枚とも上がっていれば、黒の ${rankLabel(cardOf(SPADE, 2))} は、もう列で使いません。</div>`
};

function suitName(card) {
    const marks = ['♠', '♥', '♦', '♣'];
    return `${marks[suitOf(card)]}${rankLabel(card)}`;
}

// [data-pic] の中身を入れる（起動のときに1回）
export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        const scene = SCENES[el.dataset.pic];
        if (!scene) return;
        el.className = 'pic';
        el.innerHTML = scene();
    });
}
