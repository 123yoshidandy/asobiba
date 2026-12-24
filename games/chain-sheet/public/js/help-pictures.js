/**
 * 遊び方の図。場面：tray（小さい目は盆へ）・chain（連鎖）
 */

import { dieFace } from './board.js';

const die = (color, value, note = '') => `<span class="pic-die"><span class="die ${color}">${dieFace(value)}</span><small>${note}</small></span>`;

export const SCENES = {
    tray: () => `<span class="pic-panel" role="img" aria-label="緑の4を選ぶと、2と3は盆へ移り、5と6は残る">${die('red', 2, '盆')}${die('blue', 3, '盆')}${die('green', 4, '選ぶ')}${die('orange', 5, '残る')}${die('purple', 6, '残る')}</span>`
        + '<span class="pic-cap">4を選ぶと、4より小さい目は盆へ移ります。</span>',
    chain: () => '<span class="pic-panel pic-chain" role="img" aria-label="赤の段がそろい、緑に印が付き、振り直しをもらう"><b class="c-red">赤の段</b>→<b class="c-green">緑に印</b>→<b class="c-gold">振り直し</b></span>'
        + '<span class="pic-cap">ボーナスで付けた印が、次のボーナスを呼びます。</span>'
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
