/**
 * 遊び方の図：画面と同じカード（cardHtml）とコイン・点の印で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の <div data-pic="名前"> に renderHelpPictures(root) で中身を入れる
 *   場面：bust / repel / expedition / tax / take / others
 */

import { cardHtml, icon, coinHtml, vpHtml } from './art.js';
import { CARDS, COLOR_NAMES, TAX_LIMIT } from './cards.js';
import { baseTakes } from './game.js';

const find = (test) => CARDS.find(test).id;
const ship = (color, swords) => find(c => c.kind === 'ship' && c.color === color && (swords === undefined || c.swords === swords));
const person = (role, extra = () => true) => find(c => c.kind === 'person' && c.role === role && extra(c));

// 港と同じ大きさの入れ物にカードを置く。small は名前を省いた小さいカード
const card = (id, note = '', { small = false, extra = '' } = {}) => `<div class="pic-card${small ? ' small' : ''}${extra ? ` ${extra}` : ''}"><div class="pic-slot">${cardHtml(id, { small })}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const cards = (body) => `<div class="pic-cards">${body}</div>`;
const tag = (text) => `<span class="pic-tag out">${text}</span>`;
const colorNote = (id) => `${COLOR_NAMES[CARDS[id].color]}の船`;

const yellow = ship('yellow', 1);
const green = ship('green', 1);
const yellow2 = ship('yellow', 2);
const sailor = person('sailor', c => c.cost === 3);
const pirate = person('pirate', c => c.cost === 5);
const green3 = ship('green', 3);
const skull = ship('red', null);
const exp = find(c => c.kind === 'expedition' && c.needs.join() === 'anchor,anchor');
const captain = person('captain');
const jack = person('jack');
const tax = find(c => c.kind === 'tax' && c.bonus === 'swords');
const TAKE = ['yellow', 'blue', 'green', 'red'].map(color => ship(color));
const takes = baseTakes(TAKE);
const COINS = 13;

const SCENES = {
    // 発見の失敗：港と同じ色の船
    bust: () => row(`${cards(`${card(yellow, colorNote(yellow))}${card(green, colorNote(green))}${arrow}${card(yellow2, `${colorNote(yellow2)}が来た`, { extra: 'pic-bad' })}`)}${caption([
        `港と<strong>同じ色</strong>の船が来たら ${tag('失敗')}`,
        '港を全部捨てて、手番は終わり'
    ])}`),

    // 撃退：剣の合計が船の剣以上
    repel: () => row(`${cards(`${card(sailor, '剣1')}${card(pirate, '剣2')}${arrow}${card(green3, '剣3の船', { extra: 'pic-gone' })}`)}${caption([
        '剣 1 + 2 = 3 が船の剣 3 以上なので、撃退して捨てられる',
        `${icon('i-skull', 'pic-inline')}ドクロの船は撃退できない`
    ])}`),

    // 遠征：条件の人物を捨てて点とコイン
    expedition: () => row(`${cards(`${card(exp, '遠征')}<span class="pic-arrow" aria-hidden="true">←</span>${card(captain, '船長')}${card(jack, '何でも屋')}`)}${caption([
        `船長2人の遠征に、船長と何でも屋を捨てる`,
        `${vpHtml(CARDS[exp].vp)} ${CARDS[exp].vp}点と ${coinHtml(CARDS[exp].coins)} ${CARDS[exp].coins}コイン`
    ])}`),

    // 税金：12コイン以上は半分を捨てる
    tax: () => row(`${card(tax, '税金')}${caption([
        `${TAX_LIMIT}コイン以上の人は半分を捨てる`,
        `${coinHtml(COINS)} → ${coinHtml(COINS - Math.floor(COINS / 2))}（${Math.floor(COINS / 2)}枚捨てる）`,
        `${icon('i-sword', 'pic-inline')}剣が最も多い人に1コイン`
    ])}`),

    // 取引：港の船の色の数で、取れる枚数
    take: () => row(`${cards(TAKE.map(id => card(id, COLOR_NAMES[CARDS[id].color], { small: true })).join(''))}${caption([
        `船の色が${TAKE.length}つ → <strong>${takes}枚</strong>取れる`,
        '0〜3つは1枚、5つは3枚'
    ])}`),

    // ほかの人も1枚。手番の人に1コイン
    others: () => row(`${card(green, 'ほかの人が取る')}${arrow}<span class="pic-pay">${coinHtml(1, 'big')}<span class="pic-note">手番の人へ</span></span>${caption([
        'ほかの人も順に1枚取れる',
        '取ったら手番の人に1コイン払う'
    ])}`)
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.innerHTML = SCENES[el.dataset.pic]?.() ?? '';
    });
}
