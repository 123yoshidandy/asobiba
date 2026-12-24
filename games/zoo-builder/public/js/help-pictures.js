/**
 * 遊び方の図：画面と同じマス（art.js）で、小さな場面を描く（docs/help-pictures.md）
 */

import { cellHtml } from './art.js';

const note = (text) => `<span class="pic-note">${text}</span>`;

// 5列の盤の左上に、横3の囲いと売店を置いた場面
const scene = (animals) => {
    const grid = Array(25).fill(null);
    animals.forEach((animal, c) => { grid[c] = { area: 1, animal }; });
    grid[5] = { facility: 'shop' };
    return `<div class="pic-zoo">${[0, 1, 2, 5].map(c => cellHtml(grid, c)).join('')}</div>`;
};

const SCENES = {
    baby: () => `${scene([0, null, null])}${note('→ 2匹目で')}${scene([0, 0, 0])}${note('子が生まれて満員')}`
};

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
