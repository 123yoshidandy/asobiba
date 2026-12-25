/**
 * 遊び方の図：画面と同じ盤（board.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { sampleSvg } from './board.js';

const pic = (svg, caption) => `<figure class="pic">${svg}<figcaption>${caption}</figcaption></figure>`;

const SCENES = {
    trail: () => pic(sampleSvg(7, [
        { path: [[1, 4], [2, 4], [2, 3], [2, 2], [3, 2]] },
        { path: [[5, 2], [5, 3], [4, 3], [4, 4], [4, 5]] }
    ]), '通ったマスは、そのまま壁になる'),
    crash: () => pic(sampleSvg(7, [
        { path: [[0, 1], [1, 1], [2, 1], [3, 1], [3, 2], [3, 3]] },
        { path: [[5, 3], [4, 3]], alive: false }
    ]), '相手の跡に入ろうとした 2 が脱落'),
    both: () => pic(sampleSvg(7, [
        { path: [[1, 3], [2, 3]], alive: false },
        { path: [[5, 3], [4, 3]], alive: false }
    ]), '同じマスへ入ると、2人とも脱落'),
    walls: () => pic(sampleSvg(9, [
        { path: [[1, 5], [2, 5]] },
        { path: [[7, 3], [6, 3]] }
    ], { walls: [[3, 2], [6, 3], [5, 6], [2, 5], [4, 4]] }), '障害物のある盤')
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => { el.innerHTML = SCENES[el.dataset.pic](); });
}
