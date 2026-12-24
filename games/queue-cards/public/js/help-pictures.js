/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cardHtml } from './art.js';

const card = (color, value, cls = '') => cardHtml(color * 11 + value, { cls });
const note = (text) => `<span class="pic-note">${text}</span>`;

const SCENES = {
    take: () => `${card(0, 8, 'taking')}${card(1, 2, 'taking')}${card(2, 9)}${card(3, 7, 'safe')}${card(4, 1, 'safe')}${card(5, 6, 'safe')}${note('＋')}${card(0, 3)}${note('を出すと、前の3枚は安全。赤と3以下を引き取る')}`,
    score: () => `${card(0, 9)}${card(0, 7)}${card(0, 4)}${note('赤がいちばん多ければ 3点。そうでなければ 20点')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
