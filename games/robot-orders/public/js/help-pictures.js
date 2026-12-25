/**
 * 遊び方の図：画面と同じ盤（board.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { sceneSvg } from './board.js';

const pic = (svg, caption) => `<figure class="pic">${svg}<figcaption>${caption}</figcaption></figure>`;

const SCENES = {
    move: () => pic(sceneSvg({ w: 5, h: 5, flags: [[2, 0, 1]] }, [[2, 3, 0]]), '2歩進む→旗1に着く'),
    push: () => pic(sceneSvg({ w: 5, h: 3 }, [[1, 1, 1], [2, 1, 0]]), '1 が右へ進むと、2 も押される'),
    belt: () => pic(sceneSvg({ w: 5, h: 3, belts: [[1, 1, 1], [2, 1, 1], [3, 1, 1]] }, [[1, 1, 0]]), '1枚ごとに1マス運ばれる'),
    danger: () => pic(sceneSvg({ w: 5, h: 3, pits: [[3, 1]], walls: [[1, 1, 0]] }, [[1, 1, 1]]), '穴に落ちる。太い線は壁')
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
