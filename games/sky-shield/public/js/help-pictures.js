/**
 * 遊び方の図：画面と同じ町と空の絵（render.js の draw）で描く
 * index.html の [data-pic] の中に描く。場面：shot（撃つ→爆風で消える）
 */
import { draw } from './render.js';
import { W, H, createGame } from './game.js';

export function sampleState(step) {
    const state = createGame({ level: 'normal', seed: 1 });
    state.ammo = 10;
    state.shots = [];
    state.blasts = [];
    state.meteors = [{ id: 1, x: 36, y: 46, vx: 0.08, vy: 0.3 }];
    if (step === 0) state.shots = [{ x: 44, y: 90, vx: -0.6, vy: -2.5, left: 15, tx: 36, ty: 57 }];
    else state.blasts = [{ x: 36, y: 53, r: 11, age: 20 }];
    return state;
}

const scale = 1.35;
const canvas = (step, label) => `<canvas data-step="${step}" width="${W * scale * 2}" height="${H * scale * 2}" style="width:${W * scale}px;height:${H * scale}px" role="img" aria-label="${label}"></canvas>`;

export const SCENES = {
    shot: () => `<div class="fig"><div class="fig-panel">
        <span class="fig-group">${canvas(0, '中央の台から出た弾が、×の場所へ向かう。上に火の玉')}<span class="fig-note">1. ×の場所へ弾が飛ぶ</span></span>
        <span class="fig-group">${canvas(1, '花火が開き、火の玉が爆風の中に入る')}<span class="fig-note">2. 爆風に入ると消える</span></span></div>
        <div class="fig-cap">火の玉が進む<b>少し先</b>をタップします</div></div>`
};

function paint(node) {
    const ctx = node.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(scale * 2, 0, 0, scale * 2, 0, 0);
    draw(ctx, sampleState(Number(node.dataset.step)));
}

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (!scene) return;
        node.innerHTML = scene();
        node.querySelectorAll('canvas').forEach(paint);
    });
}
