/**
 * 遊び方の図。場面：turn（回し方）・marks（色と印）
 */

import { COLOR_STYLE } from './view3d.js';

const chip = ({ fill, mark, name }) => `<span class="pic-mark"><span class="pic-chip" style="background:${fill}">${mark}</span><small>${name}</small></span>`;

const arrow = '<svg viewBox="0 0 120 90" aria-hidden="true"><g stroke="#10132b" stroke-width="3">'
    + '<rect x="24" y="15" width="30" height="30" fill="#2f9e5b"/><rect x="54" y="15" width="30" height="30" fill="#2f9e5b"/>'
    + '<rect x="24" y="45" width="30" height="30" fill="#e0483a"/><rect x="54" y="45" width="30" height="30" fill="#e0483a"/></g>'
    + '<path d="M20 30h68" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/><path d="m82 20 16 10-16 10z" fill="#fff"/></svg>';

export const SCENES = {
    turn: () => `<span class="pic-panel" role="img" aria-label="ますを横になぞると、その段が回る">${arrow}</span>`
        + '<span class="pic-cap">ますをなぞると、なぞった向きにその段が回ります。</span>',
    marks: () => `<span class="pic-panel" role="img" aria-label="${COLOR_STYLE.map((s) => `${s.name}は${s.mark}`).join('、')}">${COLOR_STYLE.map(chip).join('')}</span>`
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
