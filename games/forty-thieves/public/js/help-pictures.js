/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 置ける・置けないは、ルールの関数（game.js の stacksOn など）で決める
 *   場面：goal / layout / stack / empty / draw / found
 */

import { cardHtml, backHtml, suitIcon } from './art.js';
import { cardOf, stacksOn, PILES, FOUNDATIONS } from './game.js';

const S = 0, H = 1, D = 2;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const pile = (cards) => `<div class="pic-pile">${cards.join('')}</div>`;
const card = (value, cls = '') => cardHtml(value, { cls });
const slot = (html = '') => `<span class="pic-slot">${html}</span>`;

const SCENES = {
    // 目的：同じマークの A から K までを、組札に積む。8つの組札がすべて K まで積めたら上がり
    goal: () => pic(`${withNote(`<span class="pic-fan">${[0, 1, 2].map(rank => card(cardOf(S, rank), 'pic-on')).join('')}</span>`, '同じマークで A から')}${arrow}${withNote(slot(suitIcon(S)), '組札')}${caption([`組札は${FOUNDATIONS}つ（各マークに2つ）`, '8つとも K まで積めば上がり'])}`),

    // 盤の見方：上の段の左が山札と捨て札、右が組札。下に場の10列
    layout: () => pic(`${withNote(backHtml(), '山札')}${withNote(card(cardOf(H, 4)), '捨て札')}${withNote(`<span class="pic-fan">${[S, H, D].map(suit => slot(suitIcon(suit))).join('')}</span>`, '組札')}${caption([`上の段は、左から山札・捨て札・組札（${FOUNDATIONS}つ）`, `下に場の${PILES}列が並ぶ`])}`),

    // 重ね方：同じマークで、数字が1つ小さい札だけ
    stack: () => {
        const target = cardOf(S, 7);
        const tries = [[cardOf(S, 6), '置ける'], [cardOf(H, 6), 'マークが違う'], [cardOf(S, 5), '続かない']];
        return pic(`${withNote(card(target), '場の札')}${arrow}${tries.map(([value, text]) => {
            const ok = stacksOn(value, target);
            return `<div class="pic-card">${card(value, ok ? 'pic-on' : 'pic-ng')}${mark(ok, text)}</div>`;
        }).join('')}${caption(['♠8 の上には、<b>同じマークで1つ小さい ♠7</b> だけ重ねられる', '動かせるのは、列の一番下の<b>1枚</b>ずつ'])}`);
    },

    // 空いた列：どの札でも置ける
    empty: () => pic(`${withNote(slot('空き'), '空いた列')}${arrow}${withNote(card(cardOf(H, 5), 'pic-on'), 'どの札でも置ける')}${caption(['列が空いたら、<b>どの札でも</b>置ける', '空き列は、作るほど動きやすくなる'])}`),

    // 山札：1枚ずつめくって捨て札へ。めくり直しはない
    draw: () => pic(`${withNote(backHtml(), '山札を押す')}${arrow}${withNote(card(cardOf(D, 9), 'pic-on'), '捨て札の一番上')}${caption(['山札を<b>1枚ずつ</b>めくり、捨て札の一番上を使う', '<b>めくり直しはできない</b>ので、考えてめくる'])}`),

    // 組札：同じマークの A から順に
    found: () => {
        const base = [cardOf(S, 0), cardOf(S, 1)];
        const tries = [[cardOf(S, 2), '積める'], [cardOf(S, 3), '2 が先'], [cardOf(H, 2), 'マークが違う']];
        return pic(`${withNote(pile(base.map(value => card(value))), '組札（♠）')}${arrow}${tries.map(([value, text], i) => `<div class="pic-card">${card(value, i === 0 ? 'pic-on' : 'pic-ng')}${mark(i === 0, text)}</div>`).join('')}${caption(['組札には、<b>同じマークの A から順に</b>積む', '積んだ札は、場へ戻せない'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
