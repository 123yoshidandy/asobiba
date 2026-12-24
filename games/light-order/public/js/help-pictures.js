/**
 * 遊び方の図：パネルと、押す順（docs/help-pictures.md）
 *   場面：order（光った順） / reverse（逆の順）
 */

import { PANELS, panelSvg, panelName } from './panels.js';
import { createGame, expectedOrder } from './game.js';

export const sample = (reverse) => expectedOrder({ seq: createGame({ seed: 4 }).seq.slice(0, 3), reverse });

const chips = (list) => list.map((p, i) => `<span class="pic-chip" style="background:${PANELS[p].color}"><b>${i + 1}</b>${panelSvg(p)}</span>`).join('');

const scene = (label, reverse, cap) => {
    const seq = sample(false);
    const answer = sample(reverse);
    return `<span class="pic-panel" role="img" aria-label="光る順は${seq.map(panelName).join('、')}。${label}は${answer.map(panelName).join('、')}">`
        + `<span class="pic-row">光る ${chips(seq)}</span><span class="pic-row">押す ${chips(answer)}</span></span><span class="pic-cap">${cap}</span>`;
};

const SCENES = {
    order: () => scene('押す順', false, '光った<b>とおりの順</b>に押します。'),
    reverse: () => scene('逆の順で押す順', true, '「逆の順」では、<b>最後に光ったもの</b>から押します。')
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
