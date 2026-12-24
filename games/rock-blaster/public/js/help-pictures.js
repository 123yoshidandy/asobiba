/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：split（岩が割れる） / edge（画面の端）
 * 図の局面は、ルール（game.js）の step で作る
 */

import { drawField } from './render.js';
import { createGame, step, SIZES, W } from './game.js';

// 大きい岩1つに弾が当たって、2つに割れた局面
export function splitState() {
    const state = createGame({ level: 'normal', seed: 1 });
    for (let i = 0; i < 600 && !state.rocks.length; i++) step(state);
    const rock = { ...state.rocks[0], x: 180, y: 230, vx: 0, vy: 0, size: 3 };
    state.rocks = [rock];
    Object.assign(state.ship, { x: 20, y: 20, safe: 100 });
    state.bullets = [{ x: 180, y: 230 + SIZES[3].r, vx: 0, vy: -6, life: 20 }];
    step(state);
    for (let i = 0; i < 28; i++) step(state);
    state.ship.safe = 0;
    return state;
}

// 船と岩が、右の端にかかった局面
export function edgeState() {
    const state = createGame({ level: 'normal', seed: 1 });
    const rock = splitState().rocks[0];
    state.rocks = [{ ...rock, x: 2, y: 250 }];
    Object.assign(state.ship, { x: W - 2, y: 200, angle: 0, safe: 0 });
    return state;
}

const SCENES = {
    split: {
        view: [90, 160, 180, 140], width: 240,
        label: '大きい岩が撃たれて、2つの中くらいの岩に割れた',
        cap: `大きい岩（${SIZES[3].score}点）は<b>中の岩2つ</b>に、中の岩（${SIZES[2].score}点）は小さい岩2つ（${SIZES[1].score}点）に割れます。`,
        draw: (ctx) => drawField(ctx, splitState(), { blink: false })
    },
    edge: {
        view: [0, 165, W, 130], width: 270,
        label: '右の端にかかった船は左の端にも、左の端にかかった岩は右の端にも見えている',
        cap: '左右と上下の端はつながっています。<b>出ていくと反対側</b>から現れます。',
        draw: (ctx) => drawField(ctx, edgeState(), { blink: false })
    }
};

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
