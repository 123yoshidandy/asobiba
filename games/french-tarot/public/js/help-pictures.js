/**
 * 遊び方の図：画面と同じ札（art.js）と、同じ点の決め方（rules.js）で描く（docs/help-pictures.md）
 */

import { cardHtml } from './art.js';
import { TARGETS, EXCUSE, winningPlay } from './rules.js';

const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (cards, text) => `<div class="pic-card"><span class="pic-row">${cards.map(c => cardHtml(c)).join('')}</span>${note(text)}</div>`;
const pic = (body) => `<div class="pic">${body}</div>`;

const SCENES = {
    cards: () => pic(`${row(['KS', 'QS', 'CS', 'JS'], '王・女王・騎士・従者')}${row(['a01', 'a21', EXCUSE], '1・21・愚者')}`),
    target: () => pic(`<div class="pic-cap">${TARGETS.map((need, n) => `<div>1・21・愚者が <b>${n}枚</b>：<b>${need}点</b></div>`).join('')}</div>`),
    trumps: () => {
        const plays = [{ seat: 0, card: 'KH' }, { seat: 1, card: 'a05' }, { seat: 2, card: 'a12' }];
        const win = winningPlay(plays).card;
        return pic(`${row(plays.map(p => p.card), `強い切り札の${Number(win.slice(1))}が取る`)}`);
    }
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
