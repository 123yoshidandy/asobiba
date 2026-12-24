/**
 * 遊び方の図：画面と同じ形（shapes.js）で、正解の影と、裏返しの影を並べる
 *   場面：answer（回した影は正解）・mirror（裏返した影は不正解）・similar（一部がちがう影は不正解）
 */

import { SHAPES } from './shapes.js';
import { transform, bump } from './geometry.js';
import { shapeSvg } from './render.js';

const BASE = SHAPES[1].points; // あひる

export const SCENES = {
    answer: { other: () => transform(BASE, { angle: 90 }), mark: '○', caption: '回しただけの影は、同じ形です' },
    mirror: { other: () => transform(BASE, { flip: true }), mark: '✕', caption: '裏返した影は、ちがう形です' },
    similar: { other: () => transform(bump(BASE, 7, 1.5)), mark: '✕', caption: '一部の長さがちがう影も、ちがう形です' }
};

export const SCENE_NAMES = Object.keys(SCENES);

export function sceneHtml(name) {
    const scene = SCENES[name];
    return `<span class="pic-panel" role="img" aria-label="${scene.caption}">${shapeSvg(transform(BASE), 'pic-sample')}<b>→</b>${shapeSvg(scene.other(), 'pic-shadow')}</span>`
        + `<span class="pic-cap">${scene.mark} ${scene.caption}</span>`;
}

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
