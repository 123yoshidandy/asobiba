/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 置ける・置けないは、ルールの関数（game.js の stacksOn など）で決める
 *   場面：goal / layout / stack / run / king / draw
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { cardOf, stacksOn, rankOf, KING, RANKS, SUITS, PILES, DRAW_COUNTS } from './game.js';

const S = 0, H = 1, D = 2, C = 3;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const pile = (cards) => `<div class="pic-pile">${cards.join('')}</div>`;

const SCENES = {
    // 目的：組札は、スートごとに A から K まで
    goal: () => {
        const cards = [0, 1, 2].map(rank => cardHtml(cardOf(S, rank)));
        return pic(`<span class="pic-row">${cards.join('')}</span><span class="pic-arrow" aria-hidden="true">…</span>${cardHtml(cardOf(S, KING), { cls: 'pic-on' })}${caption(['組札は、同じスートを <b>A から K まで</b>順に重ねる', `${SUITS}つのスートの${RANKS}枚がそろえば上がり`])}`);
    },

    // 盤の見方：左上が組札、右上が山札とめくった札、下が場の7列
    layout: () => {
        const slots = Array.from({ length: SUITS }, (_, suit) => `<span class="pic-slot">${suitIcon(suit)}</span>`).join('');
        return pic(`${withNote(`<span class="pic-row">${slots}</span>`, '組札')}${withNote(cardHtml(cardOf(H, 4)), 'めくった札')}${withNote(backHtml(), '山札')}${caption([`上の段の左が組札、右が山札。下に場の${PILES}列が並ぶ`])}`);
    },

    // 重ね方：色が違って、数字が1つ小さい札
    stack: () => {
        const target = cardOf(S, 7);
        const tries = [[cardOf(H, 6), '置ける'], [cardOf(C, 6), '同じ色'], [cardOf(D, 5), '続かない']];
        return pic(`${withNote(cardHtml(target), '場の札')}${arrow}${tries.map(([card, text]) => {
            const ok = stacksOn(card, target);
            return `<div class="pic-card">${cardHtml(card, { cls: ok ? 'pic-on' : 'pic-ng' })}${mark(ok, text)}</div>`;
        }).join('')}${caption(['黒の 8 には、<b>赤の 7</b> だけ重ねられる'])}`);
    },

    // まとめて動かす：順に重なった表の札は、途中から動かせる
    run: () => {
        const moving = [cardOf(C, 8), cardOf(D, 7), cardOf(S, 6)];
        const target = cardOf(H, 9);
        const ok = stacksOn(moving[0], target);
        return pic(`${withNote(pile([backHtml(), backHtml(), ...moving.map(card => cardHtml(card, { cls: 'pic-on' }))]), '3枚まとめて')}${arrow}${withNote(pile([cardHtml(target)]), ok ? '赤の 10 の上へ' : '')}${caption(['9・8・7 をまとめて動かす', '下の伏せた札が表になる'])}`);
    },

    // 空いた列：K だけ置ける
    king: () => {
        const tries = [cardOf(D, KING), cardOf(S, KING - 1)];
        return pic(`${withNote('<span class="pic-slot">空き</span>', '空いた列')}${arrow}${tries.map(card => {
            const ok = rankOf(card) === KING;
            return `<div class="pic-card">${cardHtml(card, { cls: ok ? 'pic-on' : 'pic-ng' })}${mark(ok, ok ? '置ける' : '置けない')}</div>`;
        }).join('')}${caption(['空いた列に置けるのは <b>K</b> だけ'])}`);
    },

    // 山札：めくった札は、一番上だけ使える（3枚めくりは3枚ずつ）
    draw: () => {
        const three = Math.max(...DRAW_COUNTS);
        const fan = [cardOf(C, 3), cardOf(H, 10), cardOf(S, 1)].slice(0, three).map((card, i, list) => cardHtml(card, { cls: i === list.length - 1 ? 'pic-on' : '' }));
        return pic(`${withNote(backHtml(), '山札を押す')}${arrow}${withNote(`<span class="pic-fan">${fan.join('')}</span>`, '一番上だけ使える')}${caption([`${three}枚めくりは、${three}枚ずつめくる`, '上の札を使うと、下の札が使える'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
