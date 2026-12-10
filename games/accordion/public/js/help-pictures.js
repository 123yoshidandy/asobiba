/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 重ねられる・られないは、ルールの関数（game.js の matches など）で決める
 *   場面：goal / reach / match / stack / stuck
 */

import { cardHtml } from './art.js';
import { cardOf, matches, REACH, CARDS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const row = (cards) => `<span class="pic-row">${cards.join('')}</span>`;

const SCENES = {
    // 目的：1列に並んだ札を、1つの山にする
    goal: () => {
        const cards = [cardOf(S, 4), cardOf(H, 9), cardOf(D, 1), cardOf(C, 6), cardOf(S, 11)].map(card => cardHtml(card));
        return pic(`${withNote(row(cards), `${CARDS}枚が1枚ずつ並ぶ`)}${arrow}${withNote(cardHtml(cardOf(S, 11), { count: CARDS }), '1つの山')}${caption(['札を左へ重ねて、列を縮める', '全部が1山になれば上がり'])}`);
    },

    // 重ね先：すぐ左と、3つ左（4つ以上左は届かない）
    reach: () => {
        const piles = [cardOf(D, 12), cardOf(S, 6), cardOf(H, 2), cardOf(D, 4)];
        const moving = cardOf(D, 6);
        const at = piles.length; // 動かす札の位置
        const cell = (index, text) => {
            const ok = REACH.includes(at - index) && matches(moving, piles[index]);
            return `<div class="pic-card">${cardHtml(piles[index], { cls: ok ? 'pic-on' : REACH.includes(at - index) ? '' : 'pic-ng' })}${note(text)}</div>`;
        };
        return pic(`${cell(0, '4つ左')}${cell(1, '3つ左')}${cell(2, '')}${cell(3, 'すぐ左')}${withNote(cardHtml(moving, { cls: 'pic-on' }), '動かす札')}${caption(['右の ♦6 は、<b>すぐ左</b>の ♦4（同じスート）か、<b>3つ左</b>の ♠6（同じ数字）に重ねられる', '4つ以上左の ♦K は、同じスートでも届かない'])}`);
    },

    // 重ねられる組：スートか数字が同じ
    match: () => {
        const moving = cardOf(H, 6);
        const tries = [[cardOf(H, 12), '同じスート'], [cardOf(C, 6), '同じ数字'], [cardOf(S, 3), '違う']];
        return pic(`${withNote(cardHtml(moving, { cls: 'pic-on' }), '動かす札')}${arrow}${tries.map(([card, text]) => {
            const ok = matches(moving, card);
            return `<div class="pic-card">${cardHtml(card, { cls: ok ? 'pic-on' : 'pic-ng' })}${mark(ok, text)}</div>`;
        }).join('')}${caption(['<b>スートか数字のどちらか</b>が同じなら重ねられる'])}`);
    },

    // 重ねたあと：山ごと動き、一番上の札だけが見える
    stack: () => {
        const below = cardOf(S, 4);
        const top = cardOf(D, 4);
        return pic(`${withNote(row([cardHtml(below), cardHtml(top)]), '重ねる前')}${arrow}${withNote(cardHtml(top, { count: 2 }), '重ねたあと')}${caption(['山ごと動いて、列が1つ短くなる', '次の手は、一番上の ♦4 だけで決まる'])}`);
    },

    // 行き詰まり：どの組も重ねられない
    stuck: () => {
        const cards = [cardOf(S, 1), cardOf(H, 4), cardOf(D, 8), cardOf(C, 12)];
        const any = [[1, 0], [2, 1], [3, 2], [3, 0]].some(([from, to]) => matches(cards[from], cards[to]));
        return pic(`${withNote(row(cards.map(card => cardHtml(card, { cls: 'pic-ng' }))), '残り4山')}${mark(any, '重ねられる手がない')}${caption(['すぐ左・3つ左のどれにも重ねられなくなると行き詰まり', '残りが少ないほどよい終わり方'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
