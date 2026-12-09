/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 取れる・取れないは、ルールの関数（game.js の isExposed・valueOf など）で決める
 *   場面：goal / layout / free / pairs / draw
 */

import { cardHtml, backHtml } from './art.js';
import { cardOf, valueOf, isExposed, slotIndex, TARGET, SLOTS, ROWS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;

// 上から rows 段のピラミッド。cards は段の順に並べた札。取れる札（隠されていない札）は、ルールの関数で決める
function miniPyramid(cards, { dim = false } = {}) {
    const rows = Math.round((Math.sqrt(8 * cards.length + 1) - 1) / 2);
    const pyramid = Array.from({ length: SLOTS }, (_, i) => (i < cards.length ? cards[i] : -1));
    const game = { pyramid };
    const html = Array.from({ length: rows }, (_, r) => `<div class="pic-pyr-row">${Array.from({ length: r + 1 }, (__, c) => {
        const index = slotIndex(r, c);
        const free = isExposed(game, index);
        return cardHtml(cards[index], { cls: dim ? (free ? 'pic-on' : 'pic-ng') : '' });
    }).join('')}</div>`).join('');
    return `<div class="pic-pyr">${html}</div>`;
}

const SCENES = {
    // 目的：合計が13になる2枚を取る。K は1枚で
    goal: () => {
        const a = cardOf(S, 6); // 7
        const b = cardOf(H, 5); // 6
        const sum = valueOf(a) + valueOf(b);
        return pic(`${cardHtml(a)}<span class="pic-arrow" aria-hidden="true">＋</span>${cardHtml(b)}<span class="pic-arrow" aria-hidden="true">＝</span><b class="pic-sum">${sum}</b>${caption(['合計が <b>13</b> になる2枚を取る', '<b>K</b> は1枚で取れる'])}`);
    },

    // 盤の見方：上がピラミッド、下が山札とめくった札
    layout: () => pic(`${withNote(miniPyramid([cardOf(S, 4), cardOf(H, 8), cardOf(C, 1), cardOf(D, 9), cardOf(S, 11), cardOf(H, 2)]), 'ピラミッド（7段）')}${withNote(backHtml(), '山札')}${withNote(cardHtml(cardOf(D, 3)), 'めくった札')}${caption([`上に${ROWS}段・${SLOTS}枚のピラミッド、下に山札とめくった札`])}`),

    // 取れる札：何にも隠れていない札だけ
    free: () => pic(`${miniPyramid([cardOf(S, 4), cardOf(H, 8), cardOf(C, 1), cardOf(D, 9), cardOf(S, 11), cardOf(H, 2)], { dim: true })}${caption(['光っている札だけが使える', '上の札は、<b>下の2枚を取る</b>と使える'])}`),

    // 組み方：合計13
    pairs: () => {
        const tries = [
            [[cardOf(S, 5), cardOf(H, 6)], '6＋7'],
            [[cardOf(D, 9), cardOf(C, 2)], '10＋3'],
            [[cardOf(H, 8), cardOf(S, 4)], '9＋5'],
            [[cardOf(D, 12)], 'K だけ']
        ];
        return pic(`${tries.map(([list, text]) => {
            const ok = list.reduce((sum, card) => sum + valueOf(card), 0) === TARGET;
            return `<div class="pic-card"><span class="pic-row">${list.map(card => cardHtml(card, { cls: ok ? 'pic-on' : 'pic-ng' })).join('')}</span>${mark(ok, text)}</div>`;
        }).join('')}${caption(['A は1、J は11、Q は12、K は13'])}`);
    },

    // 山札：めくった札の一番上だけ使える
    draw: () => pic(`${withNote(backHtml(), '山札を押す')}${arrow}${withNote(cardHtml(cardOf(C, 3), { cls: 'pic-on' }), 'めくった札')}${caption(['めくった札は、一番上の1枚だけ使える', '山札がなくなったら、決まった回数だけめくり直せる'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
