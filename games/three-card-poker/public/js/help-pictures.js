/**
 * 遊び方の図：画面と同じトランプとチップ（art.js の cardHtml・backHtml・chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * 役の名前・ディーラーの資格・勝ち負け・払いの倍率は、ゲームの判定（evaluate・dealerQualifies・compareHands・ANTE_BONUS・PAIR_PLUS_PAY）から出す
 *   場面：deal / decide / qualify / versus / ranks / straight / bonus / pairplus
 */

import { cardHtml, backHtml, chipHtml } from './art.js';
import { evaluate, handName, dealerQualifies, compareHands, CATEGORY, CATEGORY_NAMES, ANTE_BONUS, PAIR_PLUS_PAY } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const item = (body, text = '') => `<div class="pic-card">${body}${note(text)}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(card => (card ? cardHtml(card, { cls }) : backHtml())).join('')}</span>`;
const mark = (text, kind = 'ng') => `<span class="pic-mark ${kind}">${text}</span>`;
const times = (n) => `${n}倍`;

// 役ごとの見本（強い順）
const SAMPLES = [
    ['9H', '8H', '7H'],   // ストレートフラッシュ
    ['7S', '7H', '7D'],   // スリーカード
    ['TS', '9H', '8D'],   // ストレート
    ['KD', '9D', '4D'],   // フラッシュ
    ['JS', 'JH', '5D'],   // ペア
    ['AS', '9H', '4D']    // ハイカード
];

const SCENES = {
    // 配る：自分の3枚は見える。ディーラーの3枚は伏せたまま
    deal: () => {
        const mine = ['KH', '8C', '4D'];
        return pic(`${item(row([null, null, null]), 'ディーラー')}${item(`${row(mine)}${chipHtml(50)}`, `あなた：${handName(mine)}・アンティ 50`)}${caption(['アンティをかけて、<b>3枚ずつ</b>配る', '自分の札は<b>自分だけ</b>に見える', 'ディーラーの札は勝負まで伏せたまま'])}`);
    },

    // プレイかフォールド
    decide: () => {
        const mine = ['QS', '6H', '4D'];
        return pic(`${item(`${row(mine)}${chipHtml(50)}`, `${handName(mine)}・アンティ 50`)}${arrow}${item(`<span class="pic-row">${chipHtml(50)}${chipHtml(50)}</span>`, 'プレイ：50 を足す')}${item(`<span class="pic-row pic-out">${chipHtml(50)}</span>`, 'フォールド：50 を失う')}${caption(['<b>プレイ</b>：アンティと同じ額を足して勝負', '<b>フォールド</b>：アンティを捨てて降りる'])}`);
    },

    // ディーラーの資格：Q ハイ以上
    qualify: () => {
        const yes = ['QS', '7H', '3D'];
        const no = ['JS', '9H', '4D'];
        return pic(`${item(row(yes), `${handName(yes)}：${dealerQualifies(yes) ? '資格あり' : '資格なし'}`)}${item(row(no), `${handName(no)}：${dealerQualifies(no) ? '資格あり' : '資格なし'}`)}${caption(['<b>Q ハイ以上</b>なら資格あり', 'ペア以上は、いつでも資格あり', '資格なしなら、アンティは等倍で勝ち、プレイは戻る'])}`);
    },

    // 勝ち負け：役を比べる
    versus: () => {
        const dealer = ['QS', '9H', '2D'];
        const win = ['KS', 'KH', '4D'];
        const lose = ['QD', '8H', '5C'];
        const mark1 = (cards) => (compareHands(evaluate(cards), evaluate(dealer)) > 0 ? '勝ち +100' : '負け −100');
        return pic(`${item(row(dealer), `ディーラー：${handName(dealer)}`)}${item(row(win, 'pic-win'), `${handName(win)}：${mark1(win)}`)}${item(row(lose), `${handName(lose)}：${mark1(lose)}`)}${caption(['アンティ 50・プレイ 50 のとき', '勝てば<b>両方が等倍</b>（+100）、負ければ<b>両方を失う</b>（−100）'])}`);
    },

    // 役の強さ
    ranks: () => pic(`<div class="pic-stack">${SAMPLES.map((cards, i) => {
        const category = evaluate(cards).category;
        return `<div class="pic-line"><b class="pic-rank ${i === 0 ? 'best' : ''}">${i + 1}</b>${row(cards)}<span>${CATEGORY_NAMES[category]}</span></div>`;
    }).join('')}</div>`),

    // ストレート：A は、いちばん強い A K Q にも、いちばん弱い A 2 3 にも使える
    straight: () => {
        const high = ['AS', 'KH', 'QD'];
        const low = ['AS', '2H', '3D'];
        const wrap = ['KS', 'AH', '2D'];
        const isStraight = (cards) => evaluate(cards).category === CATEGORY.STRAIGHT;
        return pic(`${item(row(high), `A K Q：${isStraight(high) ? 'いちばん強い' : ''}`)}${item(row(low), `A 2 3：${isStraight(low) ? 'いちばん弱い' : ''}`)}${item(row(wrap, 'pic-ng'), `K A 2：${isStraight(wrap) ? '' : mark('ストレートではない')}`)}${caption(['A は、強い端にも弱い端にも使える', 'A をまたぐ並びは、ストレートではない'])}`);
    },

    // アンティボーナス：プレイした席に、ディーラーの手に関わらず払う
    bonus: () => {
        const lines = [CATEGORY.STRAIGHT, CATEGORY.TRIPS, CATEGORY.STRAIGHT_FLUSH].map(category => [CATEGORY_NAMES[category], times(ANTE_BONUS[category]), `+${50 * ANTE_BONUS[category]}`]);
        return pic(`<div class="pic-stack">${lines.map(([name, how, gain], i) => `<div class="pic-line"><b class="pic-rank wide ${i === 2 ? 'best' : ''}">${name}</b><span>${how}</span><b class="pic-gain">${gain}</b></div>`).join('')}</div>${caption(['アンティ 50 のとき', 'プレイすれば、ディーラーに負けても払われる'])}`);
    },

    // ペアプラス：自分の3枚の役だけで決まる（フォールドしても払われる）
    pairplus: () => {
        const order = [CATEGORY.PAIR, CATEGORY.FLUSH, CATEGORY.STRAIGHT, CATEGORY.TRIPS, CATEGORY.STRAIGHT_FLUSH];
        const lines = order.map(category => [CATEGORY_NAMES[category], times(PAIR_PLUS_PAY[category]), `+${10 * PAIR_PLUS_PAY[category]}`]);
        lines.push([CATEGORY_NAMES[CATEGORY.HIGH], '負け', '−10']);
        return pic(`<div class="pic-stack">${lines.map(([name, how, gain], i) => `<div class="pic-line"><b class="pic-rank wide ${i === 4 ? 'best' : ''}">${name}</b><span>${how}</span><b class="pic-gain ${i === 5 ? 'minus' : ''}">${gain}</b></div>`).join('')}</div>${caption(['ペアプラス 10 のとき', 'ディーラーの手とは関係ない'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
