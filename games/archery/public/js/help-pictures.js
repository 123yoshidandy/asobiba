/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：target（的の点） / wind（風と落ち方）
 * 点と矢の届く所は、ルール（game.js）の arrowAt・landing で出す
 */

import { drawRange, target, mark } from './render.js';
import { createGame, landing, arrowAt, distanceOf, driftOf, swayAt, CENTER, MIN_DRAW, W } from './game.js';

// 図の的の半径と、射た2本の矢
const RADIUS = 110;
export const sampleArrows = () => [arrowAt(8, -5, RADIUS), arrowAt(-62, 40, RADIUS)];

// 照準を的の中心に置いたときの、矢の届く所（右向きの風。ゆれは除く）
export function windShot() {
    const state = createGame({ level: 'easy', seed: 1 });
    state.wind = { x: 2.5, y: 0 };
    const sway = swayAt(state, MIN_DRAW);
    const hit = landing(state, { x: Math.round(CENTER.x - sway.x), y: Math.round(CENTER.y - sway.y), t: MIN_DRAW });
    return { state, distance: distanceOf(0), drift: driftOf(state), hit };
}

const SCENES = {
    target: {
        view: [30, 30, 300, 300], width: 220,
        label: `的の絵。${sampleArrows().map(a => `${a.score}点の矢`).join('と')}が刺さっている`,
        cap: `中心が<b>10点</b>、輪が1つ外れるごとに1点下がります。`,
        draw(ctx) {
            ctx.fillStyle = '#4f8fb0';
            ctx.fillRect(30, 30, 300, 300);
            target(ctx, CENTER.x, CENTER.y - 10, RADIUS);
            sampleArrows().forEach((a, i) => {
                const x = CENTER.x + a.x;
                const y = CENTER.y - 10 + a.y;
                mark(ctx, x, y, i ? 'cpu' : 'you');
                ctx.font = '800 20px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = '#000';
                ctx.fillRect(x - 24, y + 10, 48, 24);
                ctx.fillStyle = '#fff';
                ctx.fillText(`${a.score}点`, x, y + 22);
            });
        }
    },
    wind: {
        view: [0, 0, W, 330], width: 270,
        label: '右向きの風。的の中心をねらった照準より、右下に届く印（×）が出ている',
        cap: '中心をねらうと、風下の<b>下</b>（×の所）に届きます。<b>風上の上</b>をねらいます。',
        draw(ctx) {
            const { state, distance, hit } = windShot();
            drawRange(ctx, {
                distance, wind: state.wind, sight: { x: CENTER.x, y: CENTER.y },
                guide: { x: CENTER.x + hit.x, y: CENTER.y + hit.y }
            });
        }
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
