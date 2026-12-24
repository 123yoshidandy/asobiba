/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：board（盤の見方と線）
 */

import { drawBoard } from './render.js';
import { createGame, stageData, W, H } from './game.js';

// 図の局面：最初の面に、手本の線を描いた盤
export function boardState() {
    const state = createGame({ level: 'easy', stage: 0 });
    state.strokes = stageData('easy', 0).solution;
    return state;
}

const SCENES = {
    board: {
        view: [0, 0, W, H], width: 180,
        label: '盤の絵。上に玉、下に旗の輪があり、玉の下に描いた白い線が坂になっている',
        cap: '<b>黄色い玉</b>を<b>旗の輪</b>へ。玉の下に描いた白い線が坂になります。点線の輪の中には描けません。',
        draw: (ctx) => drawBoard(ctx, boardState())
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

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
