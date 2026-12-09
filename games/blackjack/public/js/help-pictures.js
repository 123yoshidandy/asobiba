/**
 * 遊び方の図：画面と同じトランプとチップ（art.js の cardHtml・backHtml・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 合計・ブラックジャック・バストは、ゲームの判定（handValue・isNatural）から出す
 *   場面：value / deal / hit / bust / double / split / blackjack / payout / dealer
 */

import { cardHtml, backHtml, chipHtml } from './art.js';
import { handValue, isNatural, cardValue } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(card => (card ? cardHtml(card, { cls }) : backHtml())).join('')}</span>`;
const totalOf = (cards) => {
    const { total, soft } = handValue(cards);
    return total > 21 ? `${total}` : soft && total < 21 ? `${total - 10}/${total}` : `${total}`;
};
const mark = (text, kind = 'ng') => `<span class="pic-mark ${kind}">${text}</span>`;

const SCENES = {
    // 数え方：2〜10 はその数、絵札は 10、A は 1 か 11
    value: () => pic(`${[['7H', '7'], ['KS', '10'], ['AD', '1 か 11']].map(([card, text]) => item(row([card]), text)).join('')}${caption(['2〜10 は、そのままの数', 'J・Q・K は <b>10</b>', 'A は <b>1</b> か <b>11</b>（合計がよくなるほう）'])}`),

    // 配る：自分は2枚とも見える。ディーラーは1枚が伏せ札
    deal: () => {
        const mine = ['9H', '7C'];
        return pic(`${item(row(['7S', null]), 'ディーラー')}${item(row(mine), `あなた ${totalOf(mine)}`)}${caption(['ディーラーの <b>1枚は伏せたまま</b>', '全員が同時に選ぶ'])}`);
    },

    // ヒット：1枚引く。スタンド：やめる
    hit: () => {
        const before = ['9H', '7C'];
        const after = [...before, '4D'];
        return pic(`${item(row(before), `${totalOf(before)}`)}${arrow}${item(row(after, ''), `ヒット ${totalOf(after)}`)}${caption(['<b>ヒット</b>：1枚引く', '<b>スタンド</b>：そこでやめる', '21 になったら、そこで終わり'])}`);
    },

    // バスト：21 を超えたら負け
    bust: () => {
        const cards = ['9H', '7C', '8D'];
        const bust = handValue(cards).total > 21;
        return pic(`${item(row(cards.slice(0, 2)), `${totalOf(cards.slice(0, 2))}`)}${arrow}${item(row(cards, bust ? '' : ''), `${totalOf(cards)}`)}${caption([...(bust ? [mark('バスト')] : []), '21 を超えたら、その手は負け'])}`);
    },

    // ダブル：ベットを倍にして、あと1枚だけ
    double: () => {
        const before = ['5S', '6H'];
        const after = [...before, '9D'];
        return pic(`${item(`${row(before)}${chipHtml(100)}`, `${totalOf(before)}・ベット 100`)}${arrow}${item(`${row(after)}${chipHtml(200)}`, `${totalOf(after)}・ベット 200`)}${caption(['最初の2枚のときだけ', 'ベットが<b>倍</b>になり、あと<b>1枚だけ</b>引いて終わる'])}`);
    },

    // スプリット：同じ数え方の2枚を2つの手に分ける
    split: () => {
        const pair = ['8S', '8H'];
        const a = ['8S', '3D'];
        const b = ['8H', 'QC'];
        const same = cardValue(pair[0]) === cardValue(pair[1]);
        return pic(`${item(`${row(pair)}${chipHtml(100)}`, same ? '同じ数え方の2枚' : '')}${arrow}${item(`${row(a)}${chipHtml(100)}`, `${totalOf(a)}`)}${item(`${row(b)}${chipHtml(100)}`, `${totalOf(b)}`)}${caption(['ベットを足して、<b>2つの手</b>に分ける（1回まで）', '分けたエースは1枚ずつで終わり'])}`);
    },

    // ブラックジャック：最初の2枚の 21。3対2
    blackjack: () => {
        const cards = ['AS', 'KH'];
        const natural = isNatural({ cards });
        return pic(`${item(`${row(cards, 'pic-win')}${chipHtml(100)}`, natural ? 'ブラックジャック' : '')}${arrow}${item('<b class="pic-gain">+150</b>', 'ベット 100 の 3対2')}${caption(['最初の2枚が <b>A と 10 の札</b>', '分けた手の 21 は、ふつうの 21（等倍）'])}`);
    },

    // 勝ち負けと払い
    payout: () => pic(`<div class="pic-stack">${[['勝ち', '等倍', '+100'], ['ブラックジャック', '3対2', '+150'], ['引き分け', 'ベットが戻る', '±0'], ['負け・バスト', 'ベットを失う', '−100']].map(([name, how, gain], i) => `<div class="pic-line"><b class="pic-rank ${i < 2 ? 'best' : ''}">${name}</b><span>${how}</span><b class="pic-gain ${i === 3 ? 'minus' : ''}">${gain}</b></div>`).join('')}</div>${caption(['ベット 100 のとき'])}`),

    // ディーラー：16 までヒット、17 でスタンド
    dealer: () => {
        const start = ['TS', '6H'];
        const drawn = [...start, '3D'];
        return pic(`${item(row(start), `${totalOf(start)} → 引く`)}${arrow}${item(row(drawn), `${totalOf(drawn)} → やめる`)}${caption(['<b>16 まで</b>ヒット、<b>17 から</b>スタンド', '全員がバストかブラックジャックなら、引かない'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
