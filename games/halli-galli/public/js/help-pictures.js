/**
 * 遊び方の図：画面と同じカード・山札・ベル（cardSvg・backSvg・bellSvg）と、場の配置（seat・slot）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 * （「ベル！」「鳴らさない」の2つの例は、前からある #help-five・#help-miss のまま）
 *   場面：field / bell / pay / out
 */

import { cardSvg, backSvg, bellSvg } from './card-art.js';
import { COUNTS, FRUIT_NAMES, FIELD_PILES, TARGET, fiveFruits, fruitTotals } from './game.js';

// 果物の番号と数から、カードの番号を引く（main.js の例と同じ数え方）
const cardOf = (fruit, count) => fruit * COUNTS.length + COUNTS.indexOf(count);
const card = (c, extra = '') => `<div class="card${extra ? ` ${extra}` : ''}">${cardSvg(c)}</div>`;
// 画面の配置（renderTable）と同じ形。under：下に重なったカードがある
const seat = (index, top, { under = false, hit = false } = {}) => `<div class="seat"><div class="seat-head"><span class="seat-name">配置${index + 1}</span></div><div class="slot">${under ? `<div class="card under">${cardSvg(top)}</div>` : ''}${card(top, hit ? 'pic-hit' : '')}</div></div>`;
const deck = (extra = '') => `<div class="card pic-deck${extra ? ` ${extra}` : ''}">${backSvg()}</div>`;
const bell = () => `<div class="pic-bell">${bellSvg()}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const unit = (body, text) => `<div class="pic-unit">${body}${text ? note(text) : ''}</div>`;
const mark = (ok, text) => `<span class="pic-mark ${ok ? 'ok' : 'ng'}">${ok ? '○' : '✕'} ${text}</span>`;
const row = (body, extra = '') => `<div class="pic${extra ? ` ${extra}` : ''}">${body}</div>`;
const caption = (lines, extra = '') => `<div class="pic-cap${extra ? ` ${extra}` : ''}">${lines.map(l => `<div>${l}</div>`).join('')}</div>`;

const SCENES = {
    // 場の配置：6つの一番上だけを見る。同じ果物の数を足して、5つならベル
    field: () => {
        // [果物の番号, 数]。いちご 2 と 3 で5つ
        const picks = [[0, 2], [1, 1], [2, 3], [0, 3], [3, 1], [1, 2]];
        const tops = picks.map(([fruit, count]) => cardOf(fruit, count));
        const five = fiveFruits(tops);
        const totals = fruitTotals(tops);
        const sums = picks.filter(([fruit]) => five.includes(fruit)).map(([, count]) => count);
        return row(`<div class="pic-field">${tops.map((t, i) => seat(i, t, { under: i === 2, hit: five.includes(Math.floor(t / COUNTS.length)) })).join('')}</div>${caption([
            `${FIELD_PILES}つの配置の、一番上だけを見る`,
            `${five.map(f => `${FRUIT_NAMES[f]} ${sums.join('＋')}＝${totals[f]}つ`).join(' ')} → ベル！`
        ])}`);
    },

    // ベルが当たったら、表のカードを全部もらう（山札の下へ）
    bell: () => row(`${unit(bell(), `ちょうど${TARGET}つ`)}${arrow}${unit(`<div class="pic-pile">${card(cardOf(0, 2))}${card(cardOf(1, 3))}${card(cardOf(0, 3))}</div>`, '表のカード全部')}${arrow}${unit(deck(), '山札の下へ')}`),

    // 5つでないのに鳴らしたら、ほかの全員に1枚ずつ払う
    pay: () => row(`${unit(bell(), `${TARGET}つでない`)}<span class="pic-arrow ng" aria-hidden="true">✕</span>${caption(['ほかの全員に', '1枚ずつ払う'], 'fit')}<div class="pic-pays">${['A', 'B', 'C'].map(n => unit(deck('pic-small'), n)).join('')}</div>`),

    // 山札がなくなったら脱落。場のカードは次にベルを当てた人のもの
    out: () => row(`${unit('<div class="card pic-none"></div>', '山札なし')}${arrow}${mark(false, '脱落')}${caption(['場のカードはそのまま残り、', '次にベルを当てた人のもの'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
