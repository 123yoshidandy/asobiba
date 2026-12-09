/**
 * 遊び方の図：画面と同じトランプ（art.js の cardHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：goal / match / choose / place / draw / score
 */

import { cardHtml } from './art.js';
import { HAND_SIZE, handPoints, pointsOf } from './game.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const card = (c, text = '', cls = '') => `<div class="pic-card">${cardHtml(c, { cls })}${note(text)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const row = (cards, cls = '') => `<span class="pic-row">${cards.map(c => cardHtml(c, { cls })).join('')}</span>`;
const rowOf = (cards, text, win = []) => `<div class="pic-card"><span class="pic-row">${cards.map(c => cardHtml(c, { cls: win.includes(c) ? 'pic-win' : '' })).join('')}</span>${note(text)}</div>`;

const SCENES = {
    // 目的：取った札の点を競う。絵札は高い
    goal: () => pic(`${rowOf(['KS', 'QH', 'JD'], '絵札は高い点')}${arrow}<div class="pic-card"><span class="pic-score best">${handPoints(['KS', 'QH', 'JD'])}</span>${note('取り札の点')}</div>${caption(['取った札の点の合計が、一番多い人の勝ち'])}`),

    // 取る：同じ数字、または絵札どうし
    match: () => pic(`${rowOf(['7H', 'JS', '3C', '9D'], '場の札', ['7H'])}${arrow}${card('7C', '手札から出す', 'pic-win')}${arrow}<div class="pic-card"><span class="pic-row">${cardHtml('7C')}${cardHtml('7H')}</span>${note('2枚を取り札に')}</div>${caption(['同じ数字（7 と 7）の場札を取る', '絵札は、J・Q・K のどれとでも取れる'])}`),

    // 選ぶ：取れる場札が複数あるとき
    choose: () => pic(`${rowOf(['KD', 'JC', '5S'], '場の札', ['KD'])}${arrow}${card('QH', '絵札を出す')}${arrow}<div class="pic-card"><span class="pic-score best">${pointsOf('QH') + pointsOf('KD')}</span>${note('K を選ぶと 4＋3')}</div>${caption(['K も J も取れる。点の高い K を選ぶ', '取れる場札があれば、必ず取る'])}`),

    // 置く：取れる場札がなければ、場に置く
    place: () => pic(`${rowOf(['2H', 'JS', '8C'], '場の札')}${arrow}<div class="pic-card">${cardHtml('6D')}<span class="pic-mark ng">取れない</span></div>${arrow}${rowOf(['2H', 'JS', '8C', '6D'], '場に置く', ['6D'])}${caption(['同じ数字がなければ、場に置く'])}`),

    // 補充：出したあと、山札から1枚引いて手札を5枚に戻す
    draw: () => pic(`<div class="pic-card">${row(['3C', '9D', 'KS', 'AH'])}${note(`出したあと ${HAND_SIZE - 1}枚`)}</div>${arrow}<div class="pic-card">${row(['3C', '9D', 'KS', 'AH', '5S'])}${note('山札から1枚引く')}</div>${caption([`手札を${HAND_SIZE}枚に戻す`])}`),

    // 点：絵札は J=2・Q=3・K=4、ほかは1。最後に場に残った札は、最後に取った人へ
    score: () => {
        const list = ['JS', 'QH', 'KD', '7C'];
        return pic(`<div class="pic-card">${row(list)}${note(list.map(c => pointsOf(c)).join('＋'))}</div>${arrow}<div class="pic-card"><span class="pic-score">${handPoints(list)}</span>${note('取り札の点')}</div>${caption(['J は2点・Q は3点・K は4点、A〜10 は1点', '終わりに場に残った札は、最後に取った人のもの'])}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
