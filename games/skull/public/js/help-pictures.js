/**
 * 遊び方の図：画面と同じ札（discHtml）・コースター（coasterHtml）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：place / add / bid / flip / win / fail
 */

import { discHtml, coasterHtml, PLAYER_COLORS } from './art.js';
import { FLOWER, SKULL, WINS_NEEDED } from './game.js';

const ME = PLAYER_COLORS[0];
const OTHER = PLAYER_COLORS[1];
const disc = (d, color = ME, cls = '') => discHtml(d, color, { cls });
// ui.js の山（.stack）と同じ、重ねた札。札は左（上）から順に
const stack = (discs, color, note = '') => `<div class="pic-card"><div class="stack">${discs.map(d => disc(d, color, d ? 'shown' : '')).join('')}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const hand = (discs, note = '') => `<div class="pic-card"><div class="pic-hand">${discs.map(d => disc(d)).join('')}</div>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const bid = (text, note = '', cls = '') => `<div class="pic-card"><span class="pic-bid ${cls}">${text}</span>${note ? `<span class="pic-note">${note}</span>` : ''}</div>`;
const arrow = (mark = '→') => `<span class="pic-arrow" aria-hidden="true">${mark}</span>`;
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const SCENES = {
    // はじめに：手札の1枚を伏せる（ここでは、自分の札だけ花かドクロかを知っている）
    place: () => pic(`${hand([FLOWER, FLOWER, FLOWER, SKULL], '手札')}${arrow()}${stack([null], ME, '伏せる')}${caption(['全員が手札から<b>1枚</b>を伏せる'])}`),

    // 手番：もう1枚伏せる
    add: () => pic(`${stack([null], ME, '今の山')}${arrow('＋')}${hand([FLOWER], '手札')}${arrow()}${stack([null, null], ME, '2枚の山')}${caption(['手番には<b>もう1枚伏せる</b>か、挑戦する'])}`),

    // 挑戦：めくる枚数を宣言し、順に上げるかパス
    bid: () => pic(`${bid('3枚', '挑戦する')}${arrow()}${bid('4枚', '上げる')}${bid('パス', '降りる', 'off')}${caption(['めくる枚数を宣言する', '順に<b>上げる</b>か<b>パス</b>', 'いちばん大きな数の人が挑戦者'])}`),

    // めくる順：自分の山を全部、それからほかの人の山
    flip: () => pic(`${stack([FLOWER, FLOWER, FLOWER], ME, '① 自分の山：上から全部')}${arrow()}${stack([null, null], OTHER, '② ほかの人の山')}${caption(['宣言の数に届くまで、ほかの人の山の上から好きにめくる'])}`),

    // 成功：宣言の数だけ花が出たら、コースターを裏返す
    win: () => pic(`${stack([FLOWER, FLOWER, FLOWER], ME, '自分の山')}${stack([FLOWER], OTHER, 'ほかの人')}${arrow()}<div class="pic-card"><span class="pic-coaster">${coasterHtml(0, ME)}${arrow()}${coasterHtml(1, ME)}</span><span class="pic-note">裏返す</span></div>${caption([`4枚と宣言して花が4枚出たので<b>成功</b>。${WINS_NEEDED}回成功で勝ち`])}`),

    // 失敗：ドクロが出たら失敗
    fail: () => pic(`${stack([FLOWER, FLOWER], ME, '自分の山')}${stack([SKULL], OTHER, 'ほかの人のドクロ')}<span class="pic-mark ng">✕ 失敗</span>${caption(['ほかの人のドクロなら、札が1枚、見ずに取り除かれる', '自分のドクロなら、自分で選んで1枚', '札がなくなったら脱落'])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
