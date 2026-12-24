/**
 * 遊び方の図：盤と同じ描画（render.js）で小さな場面を描く
 */

import { STAGES } from './game.js';
import { COLORS, CHASER_NAMES, drawSquirrel, drawChaser, drawAcorn, drawMushroom, text } from './render.js';

export const HELP_NUMBERS = { stages: STAGES };

const SCENES = {
    swipe: {
        w: 222, h: 90,
        cap: '画面のどこでも<b>指でなぞる</b>か、下の矢印を押すと、次の分かれ道で曲がります。逆向きはすぐ戻ります。',
        draw(ctx) {
            drawSquirrel(ctx, 40, 45);
            text(ctx, '→', 74, 45, { size: 22, color: COLORS.gold });
            for (let i = 0; i < 4; i++) drawAcorn(ctx, 108 + i * 26, 45);
        }
    },
    chasers: {
        w: 222, h: 90,
        cap: '追っ手に触れると、りすが1匹へります。<b>いたち</b>は追いかけ、<b>ふくろう</b>は先回りし、<b>へび</b>は見回り、<b>きつね</b>は近くに来ると離れます。',
        draw(ctx) {
            CHASER_NAMES.forEach((name, kind) => {
                drawChaser(ctx, kind, 30 + kind * 54, 36);
                text(ctx, name, 30 + kind * 54, 68, { size: 11 });
            });
        }
    },
    mushroom: {
        w: 222, h: 90,
        cap: '<b>ねむりきのこ</b>を拾うと、追っ手がしばらく眠ります。眠っている追っ手に触れると、巣へ帰せます。',
        draw(ctx) {
            drawMushroom(ctx, 46, 42);
            text(ctx, '→', 92, 45, { size: 22, color: COLORS.gold });
            drawChaser(ctx, 0, 146, 45, { asleep: true });
            drawChaser(ctx, 1, 186, 45, { asleep: true });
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
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, w, h);
    SCENES[name].draw(ctx);
}
