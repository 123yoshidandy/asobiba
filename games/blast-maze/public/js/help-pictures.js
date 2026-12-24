/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：blast（爆風の届くマス） / items（道具）
 */

import { drawBoard, CELL } from './render.js';
import { createGame, cellOf, COLS, EMPTY } from './game.js';

// 図の局面：左上の5×3に、爆弾とこわれる壁
export function blastState() {
    const state = createGame({ seed: 3, foes: 1 });
    for (let x = 0; x < COLS; x++) state.grid[cellOf(x, 0)] = EMPTY;
    state.grid[cellOf(4, 0)] = 2;
    state.grid[cellOf(2, 2)] = 2;
    state.players[0].cell = cellOf(0, 1);
    state.players[1].cell = cellOf(4, 2);
    state.bombs = [{ cell: cellOf(2, 0), owner: 0, fuse: 120, range: 2 }];
    return state;
}

export function itemState() {
    const state = blastState();
    for (let x = 0; x < 5; x++) state.grid[cellOf(x, 0)] = EMPTY;
    state.bombs = [];
    state.items = { [cellOf(0, 0)]: 'bomb', [cellOf(2, 0)]: 'fire', [cellOf(4, 0)]: 'speed' };
    return state;
}

const SCENES = {
    blast: {
        view: [0, 0, CELL * 5, CELL * 3], width: 240,
        label: '爆弾から十字に、爆風の届くマスの印が出ている。こわれる壁はそこで爆風を止める',
        cap: '<b>印</b>のマスに爆風が届きます。爆風は<b>こわれる壁</b>を壊して止まります。',
        draw: (ctx) => drawBoard(ctx, blastState(), { motion: false })
    },
    items: {
        view: [0, 0, CELL * 5, CELL], width: 240,
        label: '左から、爆弾が増える道具、火力が上がる道具、足が速くなる道具',
        cap: '左から<b>爆弾+1</b>・<b>火力+1</b>・<b>速さ+1</b>。壁を壊すと出ることがあります。',
        draw: (ctx) => drawBoard(ctx, itemState(), { motion: false, marks: false })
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
    const { view: [x, y, vw, vh], width, draw } = SCENES[name];
    ctx.save();
    ctx.scale(width / vw, width / vw);
    ctx.translate(-x, -y);
    ctx.beginPath();
    ctx.rect(x, y, vw, vh);
    ctx.clip();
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
