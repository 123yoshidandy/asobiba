/**
 * 遊び方の図：画面と同じ描画の部品（render.js）で、場面ごとの小さな絵を描く（docs/help-pictures.md）
 * index.html の [data-pic] に renderHelpPictures(root) で中身を入れる。数字 [data-num] はルールの定数から
 */

import { CLEAR_BONUS, COLOR_COUNT, COLOR_NAMES, DROP_POINT, POP_POINT, R } from './game.js';
import { LEVEL_COUNT } from './levels.js';
import { COLORS, drawBall, label } from './render.js';

function dotted(ctx, points) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, .8)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 9]);
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.restore();
}

const balls = (ctx, list, alpha = 1) => list.forEach(([x, y, color]) => drawBall(ctx, x, y, color, R, alpha));

const ceiling = (ctx, w, y = 6) => {
    ctx.fillStyle = '#c4cdea';
    ctx.fillRect(0, y, w, 3);
};

const SCENES = {
    aim: {
        size: { w: 250, h: 190 },
        draw: (ctx) => {
            ceiling(ctx, 250);
            balls(ctx, [[60, 25, 0], [92, 25, 1], [124, 25, 1], [156, 25, 2]]);
            dotted(ctx, [[125, 165], [232, 100], [160, 56]]);
            balls(ctx, [[160, 53, 1]], 0.45);
            balls(ctx, [[125, 165, 1]]);
            label(ctx, '壁で跳ね返る', 190, 140, COLORS.gold, 12);
            label(ctx, 'ここに着く', 212, 55, COLORS.gold, 11);
            label(ctx, '指で引いて狙い、離すと撃つ', 118, 184, COLORS.text, 11);
        },
        lines: () => ['盤に指を置いて動かすと、<b>点線</b>で道筋が出ます。指を離すと撃ちます。発射台より下へ引くと、反対の向きに飛びます。']
    },
    match: {
        size: { w: 270, h: 100 },
        draw: (ctx) => {
            ceiling(ctx, 270);
            balls(ctx, [[24, 25, 0], [56, 25, 0], [40, 53, 0]]);
            label(ctx, '→', 100, 40, COLORS.gold, 22);
            balls(ctx, [[150, 25, 0], [182, 25, 0], [166, 53, 0]], 0.3);
            label(ctx, 'ぱっ！', 228, 40, COLORS.gold, 16);
            label(ctx, '同じ色が 3 つ以上つながると消える', 135, 86, COLORS.text, 12);
        },
        lines: () => [`同じ色（同じ模様）が <b>3 つ以上</b>つながると消えて、1 つ ${POP_POINT} 点。`]
    },
    drop: {
        size: { w: 250, h: 160 },
        draw: (ctx) => {
            ceiling(ctx, 250);
            balls(ctx, [[60, 25, 2], [92, 25, 1]]);
            balls(ctx, [[76, 53, 1], [108, 53, 1]], 0.3);
            balls(ctx, [[92, 108, 3], [124, 122, 4]]);
            label(ctx, '↓', 108, 84, COLORS.gold, 20);
            label(ctx, 'つながりを失った玉は落ちる', 120, 150, COLORS.text, 12);
        },
        lines: () => [`消えた玉にぶら下がっていた玉は落ちます。落とすと 1 つ <b>${DROP_POINT} 点</b>と、まとめて消すより高得点です。`]
    },
    ceiling: {
        size: { w: 270, h: 140 },
        draw: (ctx) => {
            ctx.fillStyle = '#56618a';
            ctx.fillRect(0, 0, 270, 30);
            ceiling(ctx, 270, 30);
            balls(ctx, [[70, 50, 3], [102, 50, 0], [86, 78, 2]]);
            label(ctx, '天井', 30, 15, COLORS.text, 12);
            label(ctx, '↓ 下がってくる', 200, 55, COLORS.gold, 12);
            ctx.save();
            ctx.strokeStyle = COLORS.red;
            ctx.setLineDash([8, 6]);
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(0, 112);
            ctx.lineTo(270, 112);
            ctx.stroke();
            ctx.restore();
            label(ctx, 'この線を超えたら負け', 135, 128, COLORS.red, 12);
        },
        lines: () => ['何発か撃つごとに、<b>天井が下がります</b>（終わりなしでは、上に新しい段が増えます）。残りの発数は発射台の右に出ます。']
    },
    colors: {
        size: { w: 250, h: 70 },
        draw: (ctx) => {
            for (let i = 0; i < COLOR_COUNT; i++) {
                const x = 24 + i * 40;
                balls(ctx, [[x, 26, i]]);
                label(ctx, COLOR_NAMES[i], x, 56, COLORS.text, 11);
            }
        },
        lines: () => ['玉は色ごとに<b>模様</b>が違います。撃つ玉は、盤に残っている色からだけ出ます。']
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

export const HELP_NUMBERS = { levels: LEVEL_COUNT, clear: CLEAR_BONUS };

export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-num]').forEach(span => {
        const value = HELP_NUMBERS[span.dataset.num];
        if (value !== undefined) span.textContent = String(value);
    });
    root.querySelectorAll('[data-pic]').forEach(slot => {
        const name = slot.dataset.pic;
        if (!SCENES[name]) return;
        slot.innerHTML = sceneHtml(name);
        const ctx = slot.querySelector('canvas').getContext('2d');
        if (ctx) drawScene(name, ctx);
    });
}
