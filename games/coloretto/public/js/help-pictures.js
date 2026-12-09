/**
 * 遊び方の図：画面と同じ札（cardHtml・cardBackHtml）と、集めた枚数の印（col-chip）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：draw / full / take / last / score / joker
 */

import { cardHtml, cardBackHtml } from './art.js';
import { LAST, JOKER, PLUS2, ROW_LIMIT, SCORE_TABLES, COLOR_NAMES } from './game.js';

const points = (n) => SCORE_TABLES.brown[Math.min(n, 6)];
const card = (c, note = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const back = (note = '') => `<div class="pic-card">${cardBackHtml()}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
// ui.js の renderRows と同じ形の列（札は ROW_LIMIT 枚まで）
const row = (cards, { cls = '', newAt = -1 } = {}) => {
    const slots = Array.from({ length: ROW_LIMIT }, (_, s) => (cards[s] !== undefined
        ? `<div class="slot">${cardHtml(cards[s], { cls: s === newAt ? 'pic-new' : '' })}</div>`
        : '<div class="slot empty"></div>')).join('');
    return `<div class="row ${cls}"><div class="slots">${slots}</div></div>`;
};
// ui.js の collectionHtml と同じ印（色ごとの枚数）
const chip = (color, n, sign = '') => `<span class="col-chip c-${color} ${sign}">${n}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕ 置けない</span>';

const SCENES = {
    // 山から引く：1枚表にして、好きな列に置く
    draw: () => pic(`${back('山')}${arrow}${card('green', '引いた')}${arrow}${row(['red', 'green'], { newAt: 1 })}${caption(['表にして、好きな列に置く'])}`),

    // 列は3枚まで。3枚の列には置けない
    full: () => pic(`${row(['blue', 'yellow', PLUS2], { cls: 'pic-ng' })}${row(['purple'])}${caption([`3枚の列には${ng}`, `列は${ROW_LIMIT}枚まで`])}`),

    // 列を取る：取った札は手元に。そのラウンドはもう手番がない
    take: () => pic(`${row(['red', 'red', 'blue'], { cls: 'selected' })}${arrow}<div class="pic-card"><span class="collection">${chip('red', 3)}${chip('blue', 2)}</span><span class="pic-note">手元</span></div>${caption(['列ごと取る', 'このラウンドは、もう手番がない'])}`),

    // 「最後のラウンド」の札が出たら、そのラウンドで終わり
    last: () => pic(`${card(LAST, '山から出た')}${caption(['このラウンドが最後', '全員が列を取ったら終わり'])}`),

    // 得点：多い3色がプラス、残りはマイナス、+2 は2点
    score: () => {
        const plus = [['red', 4], ['blue', 3], ['green', 2]];
        const minus = [['yellow', 2]];
        const total = plus.reduce((s, [, n]) => s + points(n), 0) - minus.reduce((s, [, n]) => s + points(n), 0) + 2;
        return pic(`<div class="pic-card"><span class="collection">${plus.map(([c, n]) => chip(c, n, 'pos')).join('')}${minus.map(([c, n]) => chip(c, n, 'neg')).join('')}<span class="col-chip c-plus2">+2</span></span><span class="pic-note">金の枠が多い3色</span></div>${caption([
            `${plus.map(([c, n]) => `${COLOR_NAMES[c]}${n}枚 ${points(n)}`).join(' ＋ ')}`,
            `${minus.map(([c, n]) => `${COLOR_NAMES[c]}${n}枚 −${points(n)}`).join('')} ＋2 ＝ <b>${total}点</b>`
        ])}`);
    },

    // ジョーカー：いちばん得になる色として数える
    joker: () => pic(`${card('red', '×3')}<span class="pic-arrow" aria-hidden="true">＋</span>${card(JOKER, '×1')}${arrow}${chip('red', 4, 'pos')}${caption([`赤3枚 ${points(3)}点 → ★を足して赤4枚 ${points(4)}点`])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
