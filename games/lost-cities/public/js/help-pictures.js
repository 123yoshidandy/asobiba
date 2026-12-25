/**
 * 遊び方の図：画面と同じカード（cardHtml・cardBackHtml）と探検の札（chipHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：play / draw / order / wager / score / long / sixth / end
 */

import { cardHtml, cardBackHtml, chipHtml } from './art.js';
import { CARDS, HAND_SIZE, EXPEDITION_COST, LONG_COUNT, LONG_BONUS, expeditionScore } from './game.js';

// その色・数字（握手は 0）のカードの番号。同じものが複数あるときは nth 枚目
const id = (color, value, nth = 0) => CARDS.filter(c => c.color === color && c.value === value)[nth].id;
const card = (cardId, note = '', cls = '') => `<div class="pic-card">${cardHtml(cardId, { cls })}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const back = (note = '') => `<div class="pic-card">${cardBackHtml()}${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
// ui.js の探検の列と同じ札（chipHtml）。newAt の札は枠で目立たせる
const exp = (ids, { newAt = -1, note = '' } = {}) => `<div class="pic-card"><div class="pic-exp c-${CARDS[ids[0]].color}"><div class="chips">${
    ids.map((c, i) => (i === newAt ? `<span class="pic-new">${chipHtml(c)}</span>` : chipHtml(c))).join('')}</div></div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const ng = '<span class="pic-mark ng">✕ 置けない</span>';

const SCENES = {
    // 出す：手札の1枚を、探検に置くか、捨て場に捨てる
    play: () => pic(`${card(id('red', 7), '手札', 'picked')}${arrow()}${exp([id('red', 4), id('red', 6), id('red', 7)], { newAt: 2, note: '探検に置く' })}${caption(['手札から1枚を出す', '探検に置くか、その色の捨て場に捨てる'])}`),

    // 引く：山札か捨て場の一番上から。今捨てたカードは引けない
    draw: () => pic(`${back('山札')}<span class="pic-arrow" aria-hidden="true">か</span>${card(id('blue', 5), '捨て場の一番上')}${arrow()}${caption([`1枚引いて、手札は${HAND_SIZE}枚にもどる`, '今捨てたカードは引けない'])}`),

    // 小さい順：置けるのは今ある札より大きい数字だけ（間は飛ばしてよい）
    order: () => pic(`${exp([id('red', 4), id('red', 6)], { note: '探検' })}${card(id('red', 5), '5', 'pic-ng')}${ng}${card(id('red', 8), '8')}<span class="pic-mark ok">○</span>${caption(['同じ色を<b>小さい順</b>に', '6のあとに5は置けない。8なら置ける'])}`),

    // 握手：数字より前にだけ置ける
    wager: () => pic(`${exp([id('red', 4)], { note: '数字を置いたあと' })}${card(id('red', 0), '握手', 'pic-ng')}${ng}${caption(['握手は、数字より<b>前</b>にだけ置ける', '握手のあとに握手は置ける'])}`),

    // 得点：握手2枚、4＋6＋9 → (19 − 20) × 3
    score: () => {
        const cards = [id('red', 0), id('red', 0, 1), id('red', 4), id('red', 6), id('red', 9)];
        const sum = 4 + 6 + 9;
        return pic(`${exp(cards)}${caption([`（${sum} − ${EXPEDITION_COST}）× （握手 2枚 + 1）`, `＝ <b class="minus">${expeditionScore(cards)}点</b>`, '始めていない色は0点'])}`);
    },

    // 長い探検：8枚以上なら +20
    long: () => {
        const cards = [2, 3, 4, 5, 6, 7, 8, 9].map(v => id('green', v));
        const sum = 2 + 3 + 4 + 5 + 6 + 7 + 8 + 9;
        return pic(`${exp(cards, { note: `${LONG_COUNT}枚以上` })}${caption([`（${sum} − ${EXPEDITION_COST}）× 1 + ${LONG_BONUS}`, `＝ <b>${expeditionScore(cards)}点</b>`])}`);
    },

    // 6色目：紫の握手と数字
    sixth: () => pic(`${card(id('purple', 0), '紫の握手')}${card(id('purple', 6), '紫の6')}${caption(['6色では、紫の12枚が加わる（全部で72枚）', '決まりは、ほかの色と同じ'])}`),

    // 終わり：山札の最後の1枚を引いたら、すぐ終わる
    end: () => pic(`${back('最後の1枚')}${arrow()}${caption(['山札の最後の1枚を引いたら、<b>すぐに</b>ラウンドが終わる'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
