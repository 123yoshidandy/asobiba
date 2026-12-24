/**
 * 遊び方の図：画面と同じ描画の部品（render.js）と、同じ物の形で、場面ごとの小さな絵を描く（docs/help-pictures.md）
 * index.html の [data-pic] に renderHelpPictures(root) で中身を入れる
 */

import { ANIMALS, PLATFORM_HALF } from './animals.js';
import { createBody } from './physics.js';
import { COLORS, drawAnimal, drawStage, label } from './render.js';
import { DROP_GAP } from './game.js';

const animal = (id) => ANIMALS.findIndex(a => a.id === id);

// 世界の座標 → 図の座標
const mapper = (w, h, k) => (x, y) => [w / 2 + x * k, h - 30 - y * k];

const put = (ctx, map, id, x, y, r = 0, options) => drawAnimal(ctx, createBody(ANIMALS[animal(id)].shape, x, y, r), animal(id), map, options);

const arrow = (ctx, x1, y1, x2, y2) => {
    ctx.save();
    ctx.strokeStyle = COLORS.gold;
    ctx.fillStyle = COLORS.gold;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x2, y2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
};

const SCENES = {
    place: {
        size: { w: 270, h: 190 },
        draw: (ctx) => {
            const map = mapper(270, 190, 0.8);
            drawStage(ctx, map, 270, 190);
            put(ctx, map, 'turtle', -10, 17);
            put(ctx, map, 'cat', 10, 110, 0, { alpha: 0.75 });
            arrow(ctx, 40, 40, 12, 40);
            arrow(ctx, 200, 40, 232, 40);
            label(ctx, '指で左右に', 222, 62, COLORS.gold, 12);
            label(ctx, '「落とす」で置く', 62, 80, COLORS.gold, 12);
        },
        lines: () => ['盤を指で<b>左右になぞる</b>と位置が動きます。回すボタンで向きを変えて、<b>「落とす」</b>で置きます。']
    },
    turn: {
        size: { w: 270, h: 110 },
        draw: (ctx) => {
            const map = (x, y) => [135 + x * 0.8, 70 - y * 0.8];
            put(ctx, map, 'rabbit', -110, 0, 0);
            put(ctx, map, 'rabbit', 0, 0, 2);
            put(ctx, map, 'rabbit', 110, 0, 6);
            label(ctx, '回す（15 度ずつ）', 135, 100, COLORS.text, 12);
        },
        lines: () => ['向きは 15 度ずつ回ります。どの向きで置くかが大切です。']
    },
    fall: {
        size: { w: 270, h: 170 },
        draw: (ctx) => {
            const map = mapper(270, 170, 0.75);
            drawStage(ctx, map, 270, 170);
            put(ctx, map, 'pig', 40, 27);
            put(ctx, map, 'penguin', PLATFORM_HALF + 30, -6, 16);
            label(ctx, '1 匹でも落ちたら終わり', 135, 20, COLORS.red, 13);
        },
        lines: () => ['台から<b>1 匹でも落ちたら</b>終わりです。交代で遊ぶときは、<b>落としたほうの負け</b>です。']
    },
    height: {
        size: { w: 250, h: 190 },
        draw: (ctx) => {
            const map = mapper(250, 190, 0.8);
            drawStage(ctx, map, 250, 190);
            put(ctx, map, 'elephant', 0, 27);
            put(ctx, map, 'chick', -6, 88);
            put(ctx, map, 'chick', 38, 44 + DROP_GAP, 0, { alpha: 0.5 });
            label(ctx, '高さと数', 200, 40, COLORS.gold, 14);
        },
        lines: () => ['ひとりで遊ぶときは、<b>何匹</b>積めるか、<b>どこまで高く</b>できるかを伸ばします。']
    }
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneSize = (name) => SCENES[name].size;

export function drawScene(name, ctx, pixelRatio = 2) {
    ctx.save();
    ctx.scale(pixelRatio, pixelRatio);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, SCENES[name].size.w, SCENES[name].size.h);
    SCENES[name].draw(ctx);
    ctx.restore();
}

export function sceneHtml(name) {
    const { w, h } = SCENES[name].size;
    const caption = SCENES[name].lines().map(line => `<div>${line}</div>`).join('');
    return `<div class="pic"><div class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;height:${h}px" aria-hidden="true"></canvas></div><div class="pic-cap">${caption}</div></div>`;
}

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(slot => {
        const name = slot.dataset.pic;
        if (!SCENES[name]) return;
        slot.innerHTML = sceneHtml(name);
        const ctx = slot.querySelector('canvas').getContext('2d');
        if (ctx) drawScene(name, ctx);
    });
}
