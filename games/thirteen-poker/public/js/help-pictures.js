/**
 * 遊び方の図：画面と同じ札（art.js）で、小さな場面を描く（docs/help-pictures.md）。役の名前はゲームの判定で出す
 */

import { cardHtml } from './art.js';
import { ROWS, handName } from './hands.js';

const row = (cards, label) => `<div class="pic-row"><span class="pic-note">${label}</span>${cards.map(c => cardHtml(c)).join('')}</div>`;

const SCENES = {
    order: () => [['8S', '8H', '2D'], ['KS', 'KD', '4C', '4H', '9S'], ['5H', '7H', '9H', 'JH', 'QH']]
        .map((cards, i) => row(cards, `${ROWS[i].name}：${handName(cards)}`)).join(''),
    hands: () => [
        ['AS', 'JD', '8C', '6H', '2S'], ['QS', 'QD', '8C', '6H', '2S'], ['JS', 'JD', '6C', '6H', '2S'], ['7S', '7D', '7C', 'KH', '2S'],
        ['5S', '6D', '7C', '8H', '9S'], ['AD', 'JD', '8D', '6D', '2D'], ['TS', 'TD', 'TC', '4H', '4S'], ['9S', '9D', '9C', '9H', '2S'], ['5C', '6C', '7C', '8C', '9C']
    ].map(cards => row(cards, handName(cards))).join('')
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
