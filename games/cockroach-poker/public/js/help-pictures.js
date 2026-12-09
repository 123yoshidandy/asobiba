/**
 * 遊び方の図：画面と同じカード（cardHtml・backHtml）と、言った種類の札（kindTag）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れる
 *   場面：give / answer / pass / lose
 */

import { cardHtml, backHtml, kindTag, icon } from './art.js';
import { KINDS, LIMIT, LIMIT_FOR_TWO } from './kinds.js';

const note = (text) => (text ? `<span class="pic-note">${text}</span>` : '');
const face = (kind, text = '', cls = '') => `<div class="pic-card">${cardHtml(kind, { cls })}${note(text)}</div>`;
const back = (text = '') => `<div class="pic-card">${backHtml()}${note(text)}</div>`;
// ui.js の「これは○○」と同じ言い方（言った種類の札）
const claim = (kind) => `<div class="pic-claim"><span>これは</span>${kindTag(kind)}</div>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const pic = (body) => `<div class="pic">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;

const SCENES = {
    // 親：伏せたカードを渡して、種類を言う（嘘でもよい）
    give: () => pic(`${back('手札から1枚')}${arrow}${claim('bat')}${caption(['伏せて渡して、種類を言う', '本当でも嘘でもよい'])}`),

    // 受ける：「本当」か「うそ」と答えて表にする。外れたら受けた人がそのカードを置く
    answer: () => pic(`${back('受けた')}${arrow}<div class="pic-card"><span class="pic-say">「本当」</span>${note('と答える')}</div>${arrow}${face('frog', `${KINDS.frog.name}だった`)}${caption([
        `「これは${KINDS.bat.name}」に「本当」と答えたが、表は${KINDS.frog.name}。<b>外れ</b>`,
        `受けた人が、${KINDS.frog.name}を自分の前に置く（当たれば、渡した人が置く）`
    ])}`),

    // 見て回す：こっそり見て、まだ見ていない人に回す
    pass: () => pic(`${back('受けた')}<div class="pic-card"><span class="pic-eye">${icon('eye')}</span>${note('こっそり見る')}</div>${arrow}${back('別の人へ')}${claim('rat')}${caption(['まだ見ていない人に伏せて渡し、同じ種類か別の種類を言う', '全員が見たカードは、<span class="pic-mark ng">✕ 回せない</span>。受けるしかない'])}`),

    // 負け：同じ種類が4枚たまる
    lose: () => pic(`<div class="pic-card"><span class="pic-row">${[0, 1, 2, 3].map(i => cardHtml('bat', { cls: i === 3 ? 'pic-new' : '' })).join('')}</span>${note(`${KINDS.bat.name}が${LIMIT}枚そろった`)}</div>${caption([`同じ種類が<b>${LIMIT}枚</b>たまった人の負け`, `2人のときは${LIMIT_FOR_TWO}枚`])}`)
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
