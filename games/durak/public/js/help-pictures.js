/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml・backHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / trump / attack / add / defend / take / transfer / draw
 * 受けられるかどうかは、ゲームの判定（beats）で決める
 */

import { cardHtml, backHtml, suitIcon, SUIT_NAMES } from './art.js';
import { HAND_SIZE, MAX_TABLE, beats, rankOf, rankName } from './game.js';

const TRUMP = 'S';
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, text = '', cls = '') => `<div class="pic-card"><span class="pic-row ${cls}">${cards.join('')}</span>${note(text)}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const backs = (count) => Array.from({ length: count }, () => backHtml());
const faces = (cards, cls = '') => cards.map(c => cardHtml(c, { cls }));
// 出した札に、受けた札を重ねた組（受けた札がなければ、出した札だけ）
const pair = (attack, defense = null, cls = '') => `<span class="pic-pair ${cls}">${cardHtml(attack)}${defense ? `<span class="pic-def">${cardHtml(defense)}</span>` : ''}</span>`;

const SCENES = {
    // 目的：手札を使い切る。最後に残った人が負け
    goal: () => pic(`${row(faces(['6H', '9S', 'QD', 'KC']), '手札', 'tight')}${arrow}<div class="pic-card"><span class="pic-score best">0枚</span>${note('上がり')}</div>${caption(['手札を<b>使い切る</b>と上がり', '最後に残った人が負け（ドゥラーク）'])}`),

    // 切り札：山札の底をめくる
    trump: () => pic(`<div class="pic-card"><span class="pic-stock">${cardHtml('8S', { cls: 'pic-side' })}${backHtml()}</span>${note('山札の底をめくる')}</div>${arrow}<div class="pic-card"><span class="pic-score best">${suitIcon(TRUMP)}</span>${note(`切り札は${SUIT_NAMES[TRUMP]}`)}</div>${caption(['めくった札のスートが<b>切り札</b>', `最初に配るのは、1人${HAND_SIZE}枚ずつ`])}`),

    // 攻める：1枚（同じ数字なら何枚でも）出す
    attack: () => {
        const hand = ['7H', '7D', '9S', 'JC'];
        const out = hand.filter(c => rankOf(c) === '7');
        return pic(`${row(hand.map(c => cardHtml(c, { cls: out.includes(c) ? 'pic-pick' : '' })), '手札', 'tight')}${arrow}${row(out.map(c => pair(c)), `${rankName(out[0])}を${out.length}枚`)}${caption(['最初は、同じ数字なら何枚でも出せる', '左隣の人が、守る人'])}`);
    },

    // 足す：場にある数字（受けた札の数字も）を足す
    add: () => {
        const table = [['8H', 'JH']];
        const hand = ['8C', 'JD', '6S'];
        const ranks = new Set(table.flat().map(rankOf));
        const add = hand.filter(c => ranks.has(rankOf(c)));
        return pic(`${row(table.map(([a, d]) => pair(a, d)), '場')}${row(hand.map(c => cardHtml(c, { cls: ranks.has(rankOf(c)) ? 'pic-pick' : 'pic-ng' })), '手札', 'tight')}${caption([`場の数字（${[...ranks].map(r => rankName(r + 'S')).join('・')}）と同じなら足せる`, `足せるのは、守る人の手札の枚数まで・最大${MAX_TABLE}組`, `足せる札：${add.length}枚`])}`);
    },

    // 守る：同じスートの強い札か、切り札で受ける
    defend: () => {
        const attack = '9H';
        const options = [['JH', '同じスートの強い札'], ['7H', '弱い札'], ['KD', 'ほかのスート'], ['6S', '切り札']];
        return pic(`<div class="pic-card">${pair(attack)}${note('出された札')}</div>${options.map(([c, text]) => `<div class="pic-card">${cardHtml(c, { cls: beats(c, attack, TRUMP) ? 'pic-pick' : 'pic-ng' })}${mark(beats(c, attack, TRUMP), text)}</div>`).join('')}`)
            + pic(`<div class="pic-card">${pair('8S')}${note('切り札が出された')}</div>${[['QS', '強い切り札'], ['6S', '弱い切り札'], ['AH', 'ほかのスート']].map(([c, text]) => `<div class="pic-card">${cardHtml(c, { cls: beats(c, '8S', TRUMP) ? 'pic-pick' : 'pic-ng' })}${mark(beats(c, '8S', TRUMP), text)}</div>`).join('')}`);
    },

    // 引き取る：受けられないと、場の札を全部引き取る
    take: () => pic(`${row([pair('QD'), pair('8C', 'JC')], '場の札')}${mark(false, 'ダイヤのQは受けられない')}${arrow}<div class="pic-card"><span class="pic-score worst">+3枚</span>${note('全部引き取る')}</div>${caption(['引き取った人は、飛ばされる', '次の人が攻める（受けきれたら、守った人が攻める）'])}`),

    // 受け流し：まだ受けていなければ、同じ数字の札を出して次の人へ
    transfer: () => pic(`${row([pair('7D')], 'AがBに攻める')}${row([cardHtml('7H', { cls: 'pic-pick' }), cardHtml('9S', { cls: 'pic-ng' })], 'Bの手札', 'tight')}${arrow}${row([pair('7D'), pair('7H')], 'Cに回す')}${caption(['同じ数字（7）の札を出して、守りを次の人に回す', '回した人は、そのあと攻める側'])}`),

    // 引く：攻めた人から順に、守った人は最後に、6枚まで引く
    draw: () => pic(`<div class="pic-card"><span class="pic-order">1</span>${note('攻めた人')}</div>${arrow}<div class="pic-card"><span class="pic-order">2</span>${note('ほかの人')}</div>${arrow}<div class="pic-card"><span class="pic-order">3</span>${note('守った人')}</div>${caption([`手札が${HAND_SIZE}枚になるまで、山札から引く`, '切り札の1枚は、山札の最後に引かれる'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
