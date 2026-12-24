/**
 * 遊び方の図：画面と同じ描画（render.js）で小さな絵を描く（docs/help-pictures.md）
 *   場面：road（道と塔） / towers（4 種類） / upgrade（強くする・売る） / enemies（敵）
 */

import { COLORS, CELL, drawTower, drawEnemy, text } from './render.js';
import { TOWERS, TOWER_KINDS, ENEMIES, WAVE_COUNT, SELL_RATE, MAX_LEVEL } from './game.js';

export const HELP_NUMBERS = { waves: WAVE_COUNT, sell: Math.round(SELL_RATE * 100), levels: MAX_LEVEL - 1 };

const road = (ctx, x, y, w, h) => {
    ctx.fillStyle = COLORS.roadEdge;
    ctx.fillRect(x, y - 2, w, h + 4);
    ctx.fillStyle = COLORS.road;
    ctx.fillRect(x, y, w, h);
};

const SCENES = {
    road: {
        w: 290, h: 110,
        cap: '敵は<b>道</b>を進みます。道のわきの草地に塔を建てて、出口に着く前に倒します。',
        draw(ctx) {
            road(ctx, 0, 62, 290, 30);
            drawTower(ctx, 'rapid', 1, 110, 34, CELL);
            drawTower(ctx, 'slow', 1, 180, 34, CELL);
            ctx.strokeStyle = COLORS.rapid;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(110, 34);
            ctx.lineTo(130, 77);
            ctx.stroke();
            for (const [type, x] of [['grunt', 60], ['grunt', 130], ['runner', 215]]) drawEnemy(ctx, type, x, 77, 11);
            text(ctx, '→', 24, 77, { size: 20, color: COLORS.dark });
            text(ctx, '出口', 264, 77, { size: 13, color: COLORS.dark });
        }
    },
    towers: {
        w: 290, h: 76,
        cap: `塔は4種類。<b>${TOWER_KINDS.map((k) => `${TOWERS[k].name}（${TOWERS[k].trait}）`).join('・')}</b>。`,
        draw(ctx) {
            TOWER_KINDS.forEach((kind, i) => {
                const x = 36 + i * 72;
                drawTower(ctx, kind, 1, x, 28, CELL);
                text(ctx, TOWERS[kind].trait, x, 62, { size: 12 });
            });
        }
    },
    upgrade: {
        w: 290, h: 76,
        cap: '塔をタップすると、<b>強くする</b>か<b>売る</b>かを選べます。段は下の点の数です。',
        draw(ctx) {
            [1, 2, 3].forEach((lv, i) => {
                drawTower(ctx, 'splash', lv, 50 + i * 95, 30, CELL);
                text(ctx, `${lv} 段`, 50 + i * 95, 64, { size: 12 });
            });
            text(ctx, '→', 97, 30, { size: 20, color: COLORS.gold });
            text(ctx, '→', 192, 30, { size: 20, color: COLORS.gold });
        }
    },
    enemies: {
        w: 290, h: 76,
        cap: '次に来る敵は、下の欄に<b>先に出ます</b>。<b>よろい</b>は小さい傷に強いので、威力の高い塔が効きます。',
        draw(ctx) {
            Object.keys(ENEMIES).forEach((type, i) => {
                const x = 30 + i * 58;
                drawEnemy(ctx, type, x, 32, type === 'boss' ? 15 : type === 'swarm' ? 8 : 12);
                text(ctx, ENEMIES[type].name, x, 62, { size: 11 });
            });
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
    const { w, h } = sceneSize(name);
    ctx.fillStyle = COLORS.grass;
    ctx.fillRect(0, 0, w, h);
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
