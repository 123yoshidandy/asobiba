/**
 * 遊び方の図：分かれ目の向きと、電車と駅の印（docs/help-pictures.md）
 *   場面：switch（分かれ目の向き） / marks（同じ印の駅へ）
 */

import { MARKS } from './render.js';

const SHAPES = [
    '<circle cx="12" cy="12" r="8"/>', '<path d="M12 3 21 19H3z"/>', '<path d="M5 5h14v14H5z"/>',
    '<path d="m12 2 3 7h7l-5.5 4.5 2 7.5-6.5-4.5L5.5 21l2-7.5L2 9h7z"/>', '<path d="M12 2 20 12 12 22 4 12z"/>', '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>'
];

export const markSvg = (i, size = 28) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="${MARKS[i].color}" stroke="#fff" stroke-width="1.5" aria-hidden="true">${SHAPES[i]}</svg>`;

const fork = (right) => {
    const on = right ? 'M50 34 85 75' : 'M50 34 15 75';
    const off = right ? 'M50 34 15 75' : 'M50 34 85 75';
    return `<svg viewBox="0 0 100 80" width="100" height="80" fill="none" stroke-linecap="round" aria-hidden="true">`
        + `<path d="M50 6v28" stroke="#cfd8c8" stroke-width="8"/><path d="${off}" stroke="#7d8a80" stroke-width="6" stroke-dasharray="1 14"/>`
        + `<path d="${on}" stroke="#ffd35c" stroke-width="10"/><circle cx="50" cy="34" r="8" fill="#fff" stroke="#3a2a00" stroke-width="3"/></svg>`;
};

const SCENES = {
    switch: () => `<span class="pic-panel" role="img" aria-label="分かれ目を押すと、左向きが右向きに変わる">${fork(false)}<b>押す →</b>${fork(true)}</span>`
        + '<span class="pic-cap">黄色い太い線と矢印が、<b>いま進む向き</b>です。</span>',
    marks: () => `<span class="pic-panel" role="img" aria-label="まるの電車はまるの駅へ、さんかくの電車はさんかくの駅へ">`
        + [0, 1, 2].map(i => `<span>${markSvg(i)}電車 → ${markSvg(i)}駅</span>`).join('')
        + '</span><span class="pic-cap">印は<b>形と色</b>の両方で見分けます。</span>'
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
