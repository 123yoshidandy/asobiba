/**
 * 遊び方の図：画面と同じカード（symbol-art.js の cardSvg）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * （「同じマークがちょうど1つ」の2枚の例は、前からある #help-cards のまま）
 *   場面：tap / take / ng / hint / end
 */

import { cardSvg } from './symbol-art.js';
import { CARDS, commonSymbol, SYMBOL_NAMES } from './deck.js';
import { LOCK_MS, HINT_TIME_MS } from './game.js';

// 画面の card と同じ丸いカード。opts は cardSvg に渡す（got：当たったマーク、wrong：まちがえたマーク、highlight：ヒント）
const card = (id, opts = {}, size = 'md', extra = '') => `<div class="card pic-${size}${extra ? ` ${extra}` : ''}">${cardSvg(id, opts)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

const MINE = 5;      // 自分のカード
const CENTER = 30;   // 真ん中のカード
const NEXT = 47;     // 次に出る真ん中のカード
const wrongOf = (a, b) => CARDS[b].find(symbol => symbol !== commonSymbol(a, b));

const SCENES = {
    // 同じマークをタップ：自分のカードと真ん中のカードの同じマーク（どちらのカードのマークでもよい）
    tap: () => {
        const common = commonSymbol(MINE, CENTER);
        return row(`${unit(card(MINE, { got: common }), '自分のカード')}${unit(card(CENTER, { got: common }), '真ん中のカード')}${caption([`同じマーク「${SYMBOL_NAMES[common]}」を`, 'タップ（どちらのマークでもよい）'])}`);
    },

    // 取る：正しければ真ん中のカードを取り、新しい自分のカードになる
    take: () => row(`${unit(card(MINE, {}, 'sm'), '自分')}${unit(card(CENTER, { got: commonSymbol(MINE, CENTER) }, 'sm'), '真ん中')}${arrow}${unit(card(CENTER, {}, 'sm', 'pic-new'), '新しい自分')}${unit(card(NEXT, {}, 'sm'), '真ん中')}`),

    // まちがい：違うマークをタップすると、2秒は取れない
    ng: () => row(`${unit(card(MINE, {}), '自分のカード')}${unit(card(CENTER, { wrong: wrongOf(MINE, CENTER) }), '真ん中のカード')}${caption([mark(false, '違うマーク'), `${LOCK_MS / 1000}秒は取れない`])}`),

    // ヒント：真ん中のカードの同じマークを光らせる（対戦は1点減り、タイムアタックは5秒足す）
    hint: () => {
        const common = commonSymbol(MINE, CENTER);
        return row(`${unit(card(MINE), '自分のカード')}${unit(card(CENTER, { highlight: common }), '真ん中のカード')}${caption(['同じマークに印が出る', `対戦は 1点減る・タイムアタックは ${HINT_TIME_MS / 1000}秒足す`])}`);
    },

    // 終わり：真ん中の山がなくなったら、取った枚数の多い人の勝ち
    end: () => {
        const taken = [['あなた', 21], ['Aさん', 18], ['Bさん', 15]];
        const max = Math.max(...taken.map(([, n]) => n));
        return row(`<div class="pic-bars">${taken.map(([who, n]) => `<div class="pic-bar"><span class="pic-who">${who}</span><span class="pic-fill${n === max ? ' win' : ''}" style="width:${Math.round(n / max * 100)}%"></span><b>${n}枚</b>${n === max ? '<span class="pic-win">勝ち</span>' : ''}</div>`).join('')}</div>${note('山がなくなったら、点（ヒントを引いた枚数）で決まる')}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
