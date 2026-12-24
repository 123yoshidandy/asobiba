/**
 * 遊び方の図：盤と同じ描画（render.js）で小さな場面を描く
 */

import { STAGES, CELL } from './game.js';
import { COLORS, drawBlock, drawBall, text } from './render.js';

export const HELP_NUMBERS = { stages: STAGES };

const block = (ctx, kind, x, y, hp = 1) => drawBlock(ctx, { kind, col: x / CELL, y, hp });

const SCENES = {
    pull: {
        w: 222, h: 110,
        cap: '画面のどこでも、指で<b>引いて放す</b>と、引いた向きと逆へ玉が飛びます。長く引くほど速くなります。',
        draw(ctx) {
            drawBall(ctx, 46, 82);
            text(ctx, '指で左下へ', 70, 100, { size: 11, color: COLORS.muted });
            for (let i = 1; i <= 7; i++) {
                ctx.fillStyle = 'rgba(255, 255, 255, .8)';
                ctx.fillRect(46 + i * 20, 82 - i * 17 + i * i * 1.3, 4, 4);
            }
            block(ctx, 'target', 192, 60);
        }
    },
    blocks: {
        w: 222, h: 96,
        cap: '<b>木</b>はすぐ壊れます。<b>石</b>は強く2回当てると壊れ、<b>鉄</b>は壊れません。<b>!</b> の樽はまわりをまとめて壊します。',
        draw(ctx) {
            [['wood', '木'], ['stone', '石'], ['iron', '鉄'], ['bomb', '樽']].forEach(([kind, name], i) => {
                block(ctx, kind, 24 + i * 48, 24, 2);
                text(ctx, name, 36 + i * 48, 68, { size: 12 });
            });
        }
    },
    fall: {
        w: 222, h: 110,
        cap: '的は、玉を当てても、<b>上にものが落ちても</b>倒れます。高いところから落ちても倒れます。下の支えをねらいましょう。',
        draw(ctx) {
            block(ctx, 'stone', 96, 14, 2);
            text(ctx, '↓', 108, 52, { size: 22, color: COLORS.gold });
            block(ctx, 'target', 96, 72);
            drawBall(ctx, 50, 26);
            text(ctx, '→', 72, 26, { size: 18, color: COLORS.gold });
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
    const { w, h } = sceneSize(name);
    ctx.fillStyle = COLORS.sky;
    ctx.fillRect(0, 0, w, h);
    SCENES[name].draw(ctx);
}
