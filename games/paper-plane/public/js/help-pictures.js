/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）。場面は scenes.js
 */

import { SCENES } from './scenes.js';

export const SCENE_NAMES = Object.keys(SCENES);

// 画面に出す大きさ（CSS の px）。view は盤の座標の [x, y, 幅, 高さ]
export function sceneSize(name) {
    const { view: [, , vw, vh], width } = SCENES[name];
    return { w: width, h: Math.round(vh * width / vw) };
}

export function sceneHtml(name) {
    const { w, h } = sceneSize(name);
    const { label, cap } = SCENES[name];
    return `<span class="pic-panel" role="img" aria-label="${label}"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${cap}</span>`;
}

export function drawScene(name, ctx) {
    const { view: [x, y, vw], width, draw } = SCENES[name];
    ctx.save();
    ctx.scale(width / vw, width / vw);
    ctx.translate(-x, -y);
    draw(ctx);
    ctx.restore();
}

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
        const ctx = el.querySelector('canvas').getContext('2d');
        if (!ctx) continue;
        ctx.scale(2, 2);
        drawScene(name, ctx);
    }
}
