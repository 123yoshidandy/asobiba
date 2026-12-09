/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 取れる・取れないは、ルールの関数（game.js の freeIn・rankOf）で決める。図の盤は小さい（横3〜4×縦2〜3）ので、盤の大きさを渡す
 *   場面：goal / free / pair / take / place
 */

import { cardHtml } from './art.js';
import { cardOf, rankOf, freeIn, CARDS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const A = null; // 空き

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = (text = '→') => `<span class="pic-arrow" aria-hidden="true">${text}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const card = (suit, rank) => cardOf(suit, rank - 1); // 数字は A=1 … K=13

/**
 * 小さな盤を描く。cells：セルごとの札（空きは null）、cols：横の数
 * on：光らせるセル、dim：取れる札以外を暗くするか
 */
function grid(cells, cols, { on = [], dim = true } = {}) {
    const rows = cells.length / cols;
    const body = cells.map((c, i) => {
        if (c === null) return '<span class="pic-slot">空き</span>';
        const blocked = dim && !freeIn(cells, i, cols, rows);
        return cardHtml(c, { cls: `${on.includes(i) ? 'pic-on' : ''} ${blocked ? 'pic-blocked' : ''}` });
    }).join('');
    return `<div class="pic-grid" style="grid-template-columns:repeat(${cols}, auto)">${body}</div>`;
}

const SCENES = {
    // 目的：同じ数字を2枚ずつ、全部取る
    goal: () => {
        const pairs = [[card(S, 7), card(D, 7)], [card(H, 12), card(C, 12)], [card(D, 3), card(S, 3)]];
        const row = pairs.map(([a, b]) => `<span class="pic-row">${cardHtml(a)}${cardHtml(b)}</span>`).join('');
        return pic(`${withNote(row, '同じ数字の2枚')}${arrow('…')}${caption([`${CARDS / 2}組、${CARDS}枚を取る`, '全部なくせば上がり'])}`);
    },

    // 取れる札：上下左右のどれかのとなりが空き
    free: () => {
        const cells = [card(S, 5), card(H, 9), card(D, 13), card(C, 3), card(H, 2), A, card(S, 7), card(C, 11), card(D, 8), card(C, 4), card(H, 12), card(S, 6)];
        const on = cells.map((_, i) => i).filter(i => freeIn(cells, i, 4, 3));
        return pic(`${grid(cells, 4, { on })}${caption(['空きの上下左右の4枚が、<b>取れる</b>', '明るい札が取れる札。暗い札は、まわりが札で埋まっていて、まだ取れない'])}`);
    },

    // ペア：同じ数字で、どちらも取れる札
    pair: () => {
        const okCells = [card(S, 7), A, card(D, 7), card(C, 3), card(H, 4), card(S, 9)];
        const ngCells = [card(S, 7), A, card(H, 2), card(D, 7), card(C, 5), card(S, 9)];
        const verdict = (cells, a, b) => rankOf(cells[a]) === rankOf(cells[b]) && freeIn(cells, a, 3, 2) && freeIn(cells, b, 3, 2);
        const okPair = verdict(okCells, 0, 2);
        const ngPair = verdict(ngCells, 0, 3);
        return pic(`<div class="pic-card">${grid(okCells, 3, { on: [0, 2] })}${mark(okPair, '両方取れる')}</div><div class="pic-card">${grid(ngCells, 3, { on: [0, 3] })}${mark(ngPair, '下の 7 が取れない')}</div>${caption(['同じ数字の2枚を、<b>順に押す</b>と消える', '1枚でも取れない札があると、ペアにならない'])}`);
    },

    // 今の札で取る
    take: () => {
        const current = card(D, 8);
        const cells = [card(S, 8), A, card(H, 3), card(C, 10), card(S, 6), card(D, 12)];
        const ok = freeIn(cells, 0, 3, 2) && rankOf(cells[0]) === rankOf(current);
        return pic(`${withNote(cardHtml(current, { cls: 'pic-on' }), '今の札')}${arrow('+')}${withNote(grid(cells, 3, { on: [0] }), '場')}${caption([`今の札と同じ数字の、取れる札を押す ${ok ? '○' : '✕'}`, '2枚が消えて、次の札が出る'])}`);
    },

    // 今の札を空きに置く：となりの札が取れなくなることがある
    place: () => {
        const current = card(H, 5);
        const before = [card(S, 9), A, card(D, 4), card(C, 12), card(H, 2), card(S, 13)];
        const after = before.map((c, i) => (i === 1 ? current : c));
        const lost = [0, 2, 4].filter(i => freeIn(before, i, 3, 2) && !freeIn(after, i, 3, 2));
        return pic(`${withNote(cardHtml(current, { cls: 'pic-on' }), '今の札')}${arrow()}${withNote(grid(before, 3, { dim: false }), '空きに置く')}${arrow()}${withNote(grid(after, 3, { on: [1] }), '置いたあと')}${caption([`置くと、となりの札（${lost.length}枚）が取れなくなった`, '置く場所は、よく選ぶ'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
