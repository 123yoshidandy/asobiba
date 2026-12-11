/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 取れる・取れないは、ルールの関数（game.js の isAdjacent・rankOf など）で決める
 *   場面：goal / layout / adjacent / refill / end
 */

import { cardHtml, backHtml } from './art.js';
import { cardOf, rankOf, isAdjacent, COLS, ROWS, SLOTS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;

// cols 列の小さな場。cards は左上から順の札（null は空き）。on に入れた番号の札は光らせ、dim に入れた番号の札は薄くする
function miniGrid(cards, { cols = COLS, on = [], dim = [] } = {}) {
    const rows = Math.ceil(cards.length / cols);
    const html = Array.from({ length: rows }, (_, r) => `<div class="pic-grid-row">${Array.from({ length: cols }, (__, c) => {
        const index = r * cols + c;
        const card = cards[index];
        if (card === undefined || card === null) return '<span class="pic-empty"></span>';
        return cardHtml(card, { cls: on.includes(index) ? 'pic-on' : dim.includes(index) ? 'pic-ng' : '' });
    }).join('')}</div>`).join('');
    return `<div class="pic-grid">${html}</div>`;
}

const SCENES = {
    // 目的：隣り合う同じ数字の2枚を取る
    goal: () => pic(`${cardHtml(cardOf(S, 6), { cls: 'pic-on' })}${cardHtml(cardOf(H, 6), { cls: 'pic-on' })}${arrow}<b class="pic-sum">取る</b>${caption(['<b>隣り合う</b>同じ数字の2枚を取る', '全部取れば上がり'])}`),

    // 盤の見方：5×5の場と山札
    layout: () => {
        const cards = [S, H, D, C, S].flatMap((suit, r) => [0, 1, 2, 3, 4].map(c => cardOf(suit, (r * 5 + c * 3) % 13)));
        return pic(`${withNote(miniGrid(cards), `場（${ROWS}×${COLS}の${SLOTS}枚）`)}${withNote(backHtml(), '山札（27枚）')}${caption(['52枚のうち25枚を場に並べ、残りが山札'])}`);
    },

    // 隣り合うとは：縦・横・斜め
    adjacent: () => {
        // 3×3の場の中の2か所を選ぶ試し。どれも真ん中の7を基準にする
        const tries = [
            [[cardOf(S, 6), cardOf(C, 2), cardOf(D, 4), cardOf(H, 6), cardOf(D, 9), cardOf(S, 11), cardOf(C, 0), cardOf(H, 8), cardOf(D, 12)], [0, 3], '縦'],
            [[cardOf(S, 6), cardOf(C, 2), cardOf(D, 4), cardOf(H, 8), cardOf(D, 6), cardOf(S, 11), cardOf(C, 0), cardOf(H, 5), cardOf(D, 12)], [0, 4], '斜め'],
            [[cardOf(S, 6), cardOf(C, 2), cardOf(D, 6), cardOf(H, 8), cardOf(D, 9), cardOf(S, 11), cardOf(C, 0), cardOf(H, 5), cardOf(D, 12)], [0, 2], '1枚あく'],
            [[cardOf(S, 6), cardOf(C, 7), cardOf(D, 4), cardOf(H, 8), cardOf(D, 9), cardOf(S, 11), cardOf(C, 0), cardOf(H, 5), cardOf(D, 12)], [0, 1], '数字が違う']
        ];
        return pic(`${tries.map(([cards, [a, b], text]) => {
            const ok = isAdjacent(a, b) && rankOf(cards[a]) === rankOf(cards[b]);
            const small = cards.slice(0, 9);
            // 3×3 のうち、ルールの関数で取れる組になっている2枚を光らせ、取れない組は薄くする
            return `<div class="pic-card">${miniGrid(small, { cols: 3, on: ok ? [a, b] : [], dim: ok ? [] : [a, b] })}${mark(ok, text)}</div>`;
        }).join('')}${caption(['縦・横・<b>斜め</b>の8方向が隣り合い', '数字が同じなら取れる（J は J どうし）'])}`);
    },

    // 詰めて補充：取った分を左上へ詰め、山札から後ろへ足す
    refill: () => {
        const before = [cardOf(S, 1), cardOf(H, 6), cardOf(D, 6), cardOf(C, 9), cardOf(S, 4)];
        const after = [cardOf(S, 1), cardOf(C, 9), cardOf(S, 4), cardOf(D, 11)];
        return pic(`${withNote(miniGrid(before, { cols: 5, on: [1, 2] }), '7を2枚取る')}${arrow}${withNote(miniGrid([...after, null], { cols: 5, on: [3] }), '左へ詰めて、山札から補充')}${caption(['取った札の後ろの札が前へ詰まり', '空いた終わりへ山札の札が入る'])}`);
    },

    // 終わり
    end: () => pic(`${withNote(cardHtml(cardOf(D, 11), { cls: 'pic-on' }), '全部取れた')}${mark(true, '上がり')}${withNote(cardHtml(cardOf(C, 4), { cls: 'pic-ng' }), '取れる組がない')}${mark(false, '行き詰まり')}${caption(['場の札が1枚もなくなれば上がり', '取れる組がなくなったら行き詰まり（元に戻せる）'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
