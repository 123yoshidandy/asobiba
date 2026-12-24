/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：push（押し出し） / slant（ふちの左をたたく） / wobble（ゆれの目盛り）
 * 図の局面は、ルール（game.js）の applyCommand と step で作る
 */

import { drawRing, W, H } from './render.js';
import { createGame, applyCommand, step, CENTER, RING } from './game.js';

// 取組が始まった局面（2人で遊ぶ形にして、CPU を動かさない）
function fight() {
    const state = createGame({ mode: 'two' });
    state.sub = 'fight';
    return state;
}

// 土俵ぎわの西を、東が押し出した局面
export function pushState() {
    const state = fight();
    state.w[1].y = CENTER.y - RING + 4;
    state.w[0].y = state.w[1].y + 64;
    applyCommand(state, { type: 'tap', seat: 0, x: 0 });
    for (let i = 0; i < 60 && state.sub === 'fight'; i++) step(state);
    return state;
}

// 東がふちの左寄りをたたいて、左斜めに跳ねた局面
export function slantState() {
    const state = fight();
    applyCommand(state, { type: 'tap', seat: 0, x: -100 });
    for (let i = 0; i < 24; i++) step(state);
    return state;
}

// 東が続けて3回たたいて、ゆれた局面
export function wobbleState() {
    const state = fight();
    state.w[0].y = CENTER.y + 120;
    for (let n = 0; n < 3; n++) {
        applyCommand(state, { type: 'tap', seat: 0, x: n % 2 ? 100 : -100 });
        for (let i = 0; i < 7; i++) step(state);
    }
    return state;
}

const SCENES = {
    push: {
        view: [0, 0, W, H], width: 210,
        label: '土俵の絵。西の力士が土俵の外へ出て、東の勝ち',
        cap: '相手の力士が<b>白い輪の外</b>へ出たら、1番取ります。',
        draw: (ctx) => drawRing(ctx, pushState(), { sway: false })
    },
    slant: {
        view: [0, 0, W, H], width: 210,
        label: '下の力士が、始めの位置（点線の丸）から左斜め上へ跳ねた',
        cap: 'ふちの<b>左寄り</b>をたたくと左斜めへ、右寄りなら右斜めへ跳ねます（点線は跳ねる前）。',
        draw(ctx) {
            drawRing(ctx, slantState(), { sway: false });
            ctx.strokeStyle = '#2b2118';
            ctx.lineWidth = 4;
            ctx.setLineDash([8, 8]);
            ctx.beginPath();
            ctx.arc(CENTER.x, CENTER.y + 55, 30, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }
    },
    wobble: {
        view: [0, H - 50, 130, 50], width: 260,
        label: 'ゆれの目盛りがほぼ満ちて、「ゆれ！転びそう」と出ている',
        cap: '続けてたたくと<b>ゆれの目盛り</b>がたまります。満ちると転んで負けです。',
        draw: (ctx) => drawRing(ctx, wobbleState(), { sway: false })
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
