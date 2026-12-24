/**
 * 遊び方の図：盤と同じ描画（render.js）で小さな場面を描く
 */

import { STAGES, TIME_LIMIT } from './game.js';
import { COLORS, drawHedgehog, drawCar, drawLog, text } from './render.js';

export const HELP_NUMBERS = { stages: STAGES, time: TIME_LIMIT };

const SCENES = {
    move: {
        w: 222, h: 96, bg: COLORS.grass,
        cap: '盤を<b>押すと前へ</b>1マス。指でなぞるか、下の矢印を押すと、その向きへ1マス進みます。',
        draw(ctx) {
            drawHedgehog(ctx, 40, 50);
            text(ctx, '↑', 60, 26, { size: 22, color: COLORS.gold });
            drawHedgehog(ctx, 130, 28, 1);
            text(ctx, '→', 188, 48, { size: 22, color: COLORS.gold });
        }
    },
    road: {
        w: 222, h: 96, bg: COLORS.road,
        cap: '<b>車</b>に触れると1回分へります。通り過ぎるのを待って渡ります。',
        draw(ctx) {
            drawCar(ctx, 20, 6, 1, 1, '#e8605a');
            drawCar(ctx, 110, 46, 2, -1, '#f0b43c');
            drawHedgehog(ctx, 40, 50);
        }
    },
    river: {
        w: 222, h: 96, bg: COLORS.river,
        cap: '川は<b>丸太に乗って</b>渡ります。丸太といっしょに流れるので、画面の外へ出ないうちに次へ。',
        draw(ctx) {
            drawLog(ctx, 20, 46, 3);
            drawLog(ctx, 110, 4, 2);
            drawHedgehog(ctx, 60, 46);
            text(ctx, '→', 172, 66, { size: 22, color: COLORS.gold });
        }
    }
};

export const sceneNames = Object.keys(SCENES);
export const sceneSize = (name) => ({ w: SCENES[name].w, h: SCENES[name].h });

export function sceneHtml(name) {
    const { w, h } = sceneSize(name);
    return `<span class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${SCENES[name].cap}</span>`;
}

export function drawScene(name, ctx) {
    const { w, h, bg } = SCENES[name];
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    SCENES[name].draw(ctx);
}
