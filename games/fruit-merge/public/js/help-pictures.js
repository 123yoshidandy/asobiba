/**
 * 遊び方の図：画面と同じ果物の描画（render.js）で描く（docs/help-pictures.md）
 *   場面：aim（落とす） / merge（くっつく） / ladder（育つ順） / over（あふれる）
 */

import { FRUITS, OVER_FRAMES, FPS, TOP_BONUS } from './game.js';
import { COLORS, drawFruit, text } from './render.js';

export const HELP_NUMBERS = { over: OVER_FRAMES / FPS, bonus: TOP_BONUS };

function box(ctx, x, y, w, h) {
    ctx.fillStyle = COLORS.box;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = COLORS.wall;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w, y);
    ctx.stroke();
}

function dashed(ctx, x1, y1, x2, y2, color = COLORS.wall) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.restore();
}

const SCENES = {
    aim: {
        w: 172, h: 160,
        cap: '箱の上を<b>指でなぞって</b>位置を決め、<b>離すと落ちます</b>。点線の先が、最初に当たる所です。',
        draw(ctx) {
            box(ctx, 8, 6, 156, 146);
            drawFruit(ctx, 1, 70, 28, 17);
            dashed(ctx, 70, 47, 70, 92);
            drawFruit(ctx, 3, 58, 122, 27);
            drawFruit(ctx, 2, 118, 128, 22);
            text(ctx, '◀ ▶', 132, 30, { size: 16, color: COLORS.gold });
        }
    },
    merge: {
        w: 290, h: 110,
        cap: '<b>同じ果物</b>がくっつくと、<b>1 つ大きい果物</b>になって点が入ります。続けてくっつくこともあります。',
        draw(ctx) {
            box(ctx, 6, 6, 278, 96);
            drawFruit(ctx, 4, 45, 66, 33);
            drawFruit(ctx, 4, 111, 66, 33);
            text(ctx, '→', 162, 66, { size: 24, color: COLORS.gold });
            drawFruit(ctx, 5, 224, 58, 40);
        }
    },
    ladder: {
        w: 290, h: 190,
        cap: '左上から右へ、この順に育ちます。<b>すいか同士</b>がくっつくと、消えて大きな点になります。',
        draw(ctx) {
            box(ctx, 4, 4, 282, 182);
            const spots = [[24, 36], [62, 36], [108, 36], [162, 36], [228, 38], [38, 96], [100, 100], [170, 104], [48, 160], [142, 150], [234, 140]];
            FRUITS.forEach((fruit, level) => {
                const r = 9 + level * 2.9;
                drawFruit(ctx, level, spots[level][0], spots[level][1], r);
                text(ctx, String(level + 1), spots[level][0], spots[level][1] + r * 0.2, { size: 11 });
            });
        }
    },
    over: {
        w: 172, h: 160,
        cap: '果物が<b>点線より上</b>にとどまると、数え始めます。そのまま終わりまで数えると、<b>あふれて終了</b>です。',
        draw(ctx) {
            box(ctx, 8, 6, 156, 146);
            ctx.fillStyle = 'rgba(232,70,60,.25)';
            ctx.fillRect(10, 6, 152, 38);
            dashed(ctx, 10, 44, 162, 44, '#d8322b');
            drawFruit(ctx, 6, 58, 102, 48);
            drawFruit(ctx, 5, 120, 110, 40);
            drawFruit(ctx, 3, 100, 48, 27);
        }
    }
};

export const SCENE_NAMES = Object.keys(SCENES);
export const sceneSize = (name) => ({ w: SCENES[name].w, h: SCENES[name].h });

export function sceneHtml(name) {
    const { w, h } = sceneSize(name);
    return `<span class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;aspect-ratio:${w}/${h}" aria-hidden="true"></canvas></span><span class="pic-cap">${SCENES[name].cap}</span>`;
}

export function drawScene(name, ctx) {
    SCENES[name].draw(ctx);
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
    for (const el of root.querySelectorAll('[data-num]')) el.textContent = HELP_NUMBERS[el.dataset.num];
}
