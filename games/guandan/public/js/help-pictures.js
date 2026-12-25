/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：strength / wild / shapes / runs / bombs / levels / tribute
 * 役の名前や出せる・出せないは、ゲームの判定（rules.js）から計算する
 */

import { cardHtml } from './art.js';
import { readPlay, KIND_NAMES, BIG, SMALL } from './rules.js';
import { GAINS } from './game.js';

const LEVEL = 5;
const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const row = (cards) => `<span class="pic-row lap">${cards.map(c => cardHtml(c, { cls: 'sm', level: LEVEL })).join('')}</span>`;
const group = (cards, text = '') => `<div class="pic-card">${row(cards)}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const nameOf = (cards) => KIND_NAMES[readPlay(cards, null, LEVEL).play.kind];
const named = (cards) => group(cards, nameOf(cards));

const SCENES = {
    strength: () => pic(`${group(['2S0', '3H0', '4D0'], '弱い')}${arrow}${group(['KC0', 'AS0', '5S0', `${SMALL}0`, `${BIG}0`], '強い')}${caption(['級が5のとき', '2 &lt; 3 &lt; … &lt; A &lt; <b>5</b> &lt; 小 &lt; 大'])}`),
    wild: () => pic(`${group(['5H0'], '万能札')}${arrow}${group(['9S0', '9D0', '5H0'], nameOf(['9S0', '9D0', '5H0']))}${caption(['ハートの級札は、好きな札の代わり'])}`),
    shapes: () => pic([['7S0'], ['9S0', '9H0'], ['6S0', '6H0', '6D0'], ['KS0', 'KH0', 'KD0', '4C0', '4D0']].map(named).join('')),
    runs: () => pic(`${named(['6S0', '7H0', '8D0', '9C0', 'TS0'])}${named(['7S0', '7H0', '8S0', '8H0', '9C0', '9D0'])}${named(['JS0', 'JH0', 'JD0', 'QS0', 'QH0', 'QD0'])}${caption(['順子は5枚、連続ペアは3組、連続3枚は2組ちょうど'])}`),
    bombs: () => pic(`${group(['8S0', '8H0', '8D0', '8C0'], '4枚')}${group(['3D0', '4D0', '6D0', '7D0', '5H0'], '同じマーク')}${group([`${SMALL}0`, `${SMALL}1`, `${BIG}0`, `${BIG}1`], 'ジョーカー4枚')}`),
    levels: () => pic(Object.entries(GAINS).map(([place, gain]) => `<div class="pic-card"><span class="pic-chip">味方が${Number(place) + 1}番目</span>${note(`${gain}段上がる`)}</div>`).join('')),
    tribute: () => pic(`${group([`${SMALL}0`], '負けた人が貢ぐ')}${arrow}${group(['3C0'], '10以下を返す')}`)
};

export function renderHelpPictures(root) {
    root?.querySelectorAll('[data-pic]').forEach(el => {
        el.innerHTML = SCENES[el.dataset.pic]?.() ?? '';
    });
}
