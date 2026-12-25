/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 置ける・置けないは、ルールの関数（game.js の stacksOn・follows など）で決める
 *   場面：goal / layout / stack / run / empty / deal / set / scorpion
 */

import { cardHtml, backHtml } from './art.js';
import { cardOf, stacksOn, rankOf, PILES, RANKS, SETS, KING } from './game.js';

const S = 0, H = 1;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const withNote = (body, text) => `<div class="pic-card">${body}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const pile = (cards) => `<div class="pic-pile">${cards.join('')}</div>`;
const card = (value, cls = '') => cardHtml(value, { cls });

// 同じマークで K から A まで、続けた13枚（先頭が K）
const fullRun = (suit) => Array.from({ length: RANKS }, (_, i) => cardOf(suit, KING - i));

const SCENES = {
    // 目的：同じマークの K から A までを1組にして取り除く。8組で上がり
    goal: () => pic(`${withNote(pile([card(cardOf(S, KING)), card(cardOf(S, KING - 1)), card(cardOf(S, 1)), card(cardOf(S, 0))]), 'K から A まで')}${arrow}${withNote('<span class="pic-slot">取り除く</span>', '1組')}${caption(['同じマークの <b>K から A まで13枚</b>をそろえると、場から取り除かれる', `${SETS}組を取り除けば上がり`])}`),

    // 盤の見方：上の段の右が山札、左が取り除いた組。下に場の10列
    layout: () => pic(`${withNote(pile([card(cardOf(S, 0))]), '取り除いた組')}${withNote(`<span class="pic-fan">${backHtml()}${backHtml()}</span>`, '山札')}${caption([`上の段の左が取り除いた組、右が山札。下に場の${PILES}列が並ぶ`, '山札からは、10枚を一度に配る'])}`),

    // 重ね方：数字が1つ小さい札なら、マークが違っても重ねられる
    stack: () => {
        const target = cardOf(S, 7);
        const tries = [[cardOf(H, 6), '置ける'], [cardOf(S, 6), '置ける'], [cardOf(S, 5), '続かない']];
        return pic(`${withNote(card(target), '場の札')}${arrow}${tries.map(([value, text]) => {
            const ok = stacksOn(value, target);
            return `<div class="pic-card">${card(value, ok ? 'pic-on' : 'pic-ng')}${mark(ok, text)}</div>`;
        }).join('')}${caption(['8 には、マークを問わず、<b>数字が1つ小さい 7</b> を重ねられる'])}`);
    },

    // まとめて動かす：同じマークで順に続いた札だけ
    run: () => {
        const same = [cardOf(S, 8), cardOf(S, 7), cardOf(S, 6)];
        const mixed = [cardOf(S, 8), cardOf(H, 7), cardOf(S, 6)];
        return pic(`${withNote(pile(same.map(value => card(value, 'pic-on'))), '同じマーク')}${mark(true, 'まとめて動かせる')}${withNote(pile(mixed.map(value => card(value, 'pic-ng'))), '途中で変わる')}${mark(false, '動かせない')}${caption(['まとめて動かせるのは、<b>同じマークで順に続いた札</b>だけ', '伏せた札の上が空くと、その札が表になる'])}`);
    },

    // 空いた列：どの札でも、続きの札ごと置ける
    empty: () => {
        const run = [cardOf(H, 5), cardOf(H, 4)];
        return pic(`${withNote('<span class="pic-slot">空き</span>', '空いた列')}${arrow}${withNote(pile(run.map(value => card(value, 'pic-on'))), 'どの札でも置ける')}${caption(['空いた列には、<b>どの札でも</b>置ける', 'ただし、空いた列があるうちは、山札を配れない'])}`);
    },

    // 山札：10枚を、各列に1枚ずつ。空いた列があると配れない
    deal: () => {
        const dealt = [cardOf(S, 2), cardOf(H, 9), cardOf(S, 5)];
        return pic(`${withNote(backHtml(), '山札を押す')}${arrow}${withNote(`<span class="pic-fan">${dealt.map(value => card(value, 'pic-on')).join('')}</span>`, '各列に1枚ずつ（10枚）')}${caption([`${PILES}列すべてに札があるときだけ配れる`, '山札は5回で、配り終わる'])}`);
    },

    // スコーピオン：上に何が重なっていても、まとめて同じマークの1つ大きい札へ
    scorpion: () => {
        const group = [cardOf(H, 6), cardOf(S, 11), cardOf(H, 2)];
        return pic(`${withNote(pile(group.map(value => card(value, 'pic-on'))), 'ハートの7から上')}${arrow}${withNote(card(cardOf(H, 7)), '同じマークの8')}${caption(['下の <b>7</b> を動かすと、上の札もいっしょに動く', '置けるのは、同じマークで数字が1つ大きい札の上だけ'])}`);
    },

    // 取り除き：同じマークの K から A がそろうと、列から消える
    set: () => {
        const run = fullRun(S);
        const shown = [run[0], run[1], run[10], run[11], run[12]];
        const ok = rankOf(run[0]) === KING && rankOf(run[12]) === 0;
        return pic(`${withNote(pile([backHtml(), ...shown.map(value => card(value, 'pic-on'))]), ok ? 'K から A まで13枚' : '')}${arrow}${withNote(pile([backHtml()]), '伏せた札が表になる')}${caption(['K から A がそろうと、その13枚が取り除かれる', '点は、取り除くたびに増える'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
