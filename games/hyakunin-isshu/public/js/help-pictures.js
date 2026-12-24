/**
 * 遊び方の図。場面：read（読みと取り札）・kimariji（決まり字）
 */

import { poemOf } from './poems.js';
import { torifuda } from './card-view.js';
import { kimariji } from './kimariji.js';

const card = (no) => `<span class="card" aria-label="${poemOf(no).lower}">${torifuda(poemOf(no).lower)}</span>`;
const reading = (no) => {
    const head = kimariji(no);
    return `<span class="pic-read"><b>${head}</b>${poemOf(no).upper.split(' ')[0].slice(head.length)}…</span>`;
};

export const SCENES = {
    read: () => `<span class="pic-panel">${reading(1)}<span aria-hidden="true">→</span>${card(1)}</span>`
        + '<span class="pic-cap">上の句が読まれたら、続きの下の句の札を取ります。</span>',
    kimariji: () => `<span class="pic-panel">${reading(87)}<span aria-hidden="true">→</span>${card(87)}</span>`
        + `<span class="pic-cap">赤い字が決まり字です。「${kimariji(87)}」まで出れば取れます。</span>`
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
