/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / swap / match / multi / special / burn / take / blind
 * 出せるかどうかは、ゲームの判定（canPlayOn）で決める
 */

import { cardHtml, backHtml } from './art.js';
import { canPlayOn } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const one = (card, text, cls = '') => `<div class="pic-card">${cardHtml(card, { cls })}${text}</div>`;
const cards = (list, cls = '') => list.map(card => cardHtml(card, { cls }));
const backs = (n) => Array.from({ length: n }, () => backHtml());
// 札 card を top の上に出せるかの印つき（出せる札は金の輪、出せない札は暗く）
const test = (top, card, text) => {
    const ok = canPlayOn(card, top);
    return one(card, mark(ok, text), ok ? 'pic-pick' : 'pic-ng');
};

const SCENES = {
    // 目的：手札・上の札・下の札をすべてなくした人の勝ち
    goal: () => pic(`${row(cards(['4C', '9D', 'KH']), '手札', 'tight')}${row(cards(['3S', 'QD', 'AC']), '上の札', 'tight')}${row(backs(3), '下の札', 'tight')}${arrow}<div class="pic-card"><span class="pic-empty" aria-hidden="true"></span>${note('全部なくす')}</div>${caption(['9枚を、最初になくした人の勝ち'])}`),

    // 入れ替え：強い札を上の札へ
    swap: () => pic(`${row(cards(['AS', '4C']), '手札', 'tight')}${row(cards(['3H', '6D']), '上の札', 'tight')}${arrow}${row(cards(['3H', '4C']), '手札', 'tight')}${row(cards(['AS', '6D']), '上の札', 'tight')}${caption(['手札の A と上の札の 3 を入れ替え', '強い札を上の札に置く'])}`),

    // 出す札：場の札と同じか大きい
    match: () => {
        const top = '7H';
        return pic(`${one(top, note('場の札'))}${arrow}${test(top, '9S', '大きい')}${test(top, '7D', '同じ')}${test(top, '4C', '小さい')}${caption(['同じか大きければ出せる', '強さは 3 → A の順'])}`);
    },

    // まとめて出す：同じ数字は何枚でも
    multi: () => {
        const top = '5S';
        return pic(`${one(top, note('場の札'))}${arrow}${row(cards(['8C', '8D', '8H'], 'pic-pick'), '同じ数字を3枚', 'tight')}${caption(['同じ数字なら、まとめて出せる', '出したあと、手札は3枚まで引く'])}`);
    },

    // 特別な札：2 はリセット、10 は焼却
    special: () => {
        const top = 'KS';
        return pic(`${one(top, note('場の札'))}${arrow}${one('2C', mark(canPlayOn('2C', top), 'リセット'), 'pic-pick')}${one('TD', mark(canPlayOn('TD', top), '焼却'), 'pic-pick')}${caption(['<b>2</b>：いつでも出せる。次の人は何でも出せる', '<b>10</b>：場を捨てて、もう一度出す'])}`);
    },

    // 焼却：同じ数字が4枚続いたら
    burn: () => pic(`${row(cards(['9H', '9S', '9C', '9D'], 'pic-pick'), '同じ数字が4枚', 'tight')}${arrow}<div class="pic-card"><span class="pic-empty" aria-hidden="true"></span>${note('焼却')}</div>${caption(['人をまたいでもよい', '焼却したら、出した人がもう一度出す'])}`),

    // 出せないとき：場の札を全部取る
    take: () => {
        const top = 'AS';
        const hand = ['4C', '9D', 'JH'];
        return pic(`${one(top, note('場の札'))}${row(cards(hand, 'pic-ng'), '出せる札がない', 'tight')}${arrow}<div class="pic-card"><span class="pic-row tight">${[...cards(hand), ...backs(1)].join('')}</span>${note('場の札を取る')}</div>${caption(['場の札を、全部手札に加える', '次の人の番になる'])}`);
    },

    // 下の札：見ずにめくる
    blind: () => {
        const top = '9S';
        return pic(`${one(top, note('場の札'))}${row(backs(3), '下の札を1枚選ぶ', 'tight')}${arrow}${test(top, 'QC', '出せた')}${test(top, '4D', '取る')}${caption(['めくった札が出せなければ、その札も含めて場の札を取る'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
