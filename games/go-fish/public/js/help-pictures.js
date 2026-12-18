/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / deal / ask / get / fish / book / empty / end
 * ブックが成り立つ枚数は、ゲームの定義（BOOK_SIZE）を使う
 */

import { cardHtml, backHtml, fishHtml } from './art.js';
import { BOOK_SIZE, SUITS } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const backs = (count) => Array.from({ length: count }, () => backHtml());
const person = (name, text = '') => `<div class="pic-card"><span class="pic-person">${name}</span>${note(text)}</div>`;
const book = (rank) => `<span class="book">${rank}</span>`;
const score = (count, best) => `<span class="pic-score ${best ? 'best' : ''}">${count}ブック</span>`;
// 同じ数字の札（スートの順に count 枚）
const same = (rank, count, cls = '') => SUITS.slice(0, count).map(suit => cardHtml(rank + suit, { cls }));

const SCENES = {
    // 目的：同じ数字の4枚（ブック）をたくさん作る
    goal: () => pic(`${row(same('7', BOOK_SIZE), '同じ数字が4枚')}${arrow}<div class="pic-card">${book('7')}${note('ブック')}</div>${caption(['ブックを<b>いちばん多く</b>作った人の勝ち'])}`),

    // はじめ：手札と、伏せた山札
    deal: () => pic(`${row([cardHtml('3S'), cardHtml('3D'), cardHtml('7H'), cardHtml('9C'), cardHtml('KS')], '手札（3〜4人は5枚）', 'tight')}<div class="pic-card"><span class="pic-row tight">${backs(3).join('')}</span>${note('山札')}</div>${caption(['配ったあとの残りが山札'])}`),

    // たずねる：持っている数字を選んで、相手にたずねる
    ask: () => pic(`${row([cardHtml('3S'), cardHtml('7H', { cls: 'pic-pick' }), cardHtml('7D', { cls: 'pic-pick' }), cardHtml('KC')], '手札から数字を選ぶ', 'tight')}${arrow}${person('CPU1', 'に「7」をください')}${caption(['自分が持っている数字だけ、たずねられる'])}`),

    // もらう：持っていたら全部もらい、もう一度たずねる
    get: () => pic(`${person('CPU1', '7を持っている')}${arrow}${row(same('7', 2), '2枚もらう')}${caption(['もらえたら、<b>もう一度</b>たずねられる'])}`),

    // ゴーフィッシュ：持っていなければ山札から1枚
    fish: () => pic(`${person('CPU1', '7は持っていない')}${arrow}<div class="pic-card">${fishHtml({ cls: 'pic-fish' })}${note('ゴーフィッシュ！')}</div>${arrow}${row(backs(1), '山札から1枚')}${caption(['引いたのが「7」なら、もう一度たずねられる', 'そうでなければ、次の人の番'])}`),

    // ブック：4枚そろったら出す
    book: () => pic(`${row(same('7', BOOK_SIZE), '4枚そろった')}${arrow}<div class="pic-card">${book('7')}${note('自分の前に出す')}</div>${caption(['出した札は、もう使わない'])}`),

    // 手札がなくなったら：山札から1枚引いて始める
    empty: () => pic(`<div class="pic-card"><span class="pic-score">手札 0枚</span>${note('自分の番')}</div>${arrow}${row(backs(1), '山札から1枚')}${caption(['引いてから、たずねる', '山札もなければ、番は飛ばされる'])}`),

    // 終わり：13個のブックが出そろったら、いちばん多い人の勝ち
    end: () => pic(`<div class="pic-card">${score(6, true)}${note('1位')}</div><div class="pic-card">${score(4, false)}${note('2位')}</div><div class="pic-card">${score(3, false)}${note('3位')}</div>${caption(['13個のブックが出そろったら終わり', '同じ数なら、みんな勝ち'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
