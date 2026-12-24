/**
 * 遊び方の図：盤と同じ描画（render.js）で小さな場面を描く
 *   場面：drag（指の操作） / hit（当たり判定） / power（強化） / enemies（敵） / bosses（親玉）
 */

import { STAGES, MAX_POWER, BOSSES } from './game.js';
import { COLORS, drawShip, drawEnemy, drawBoss, drawBullet, drawDrop, drawShot, text } from './render.js';

export const HELP_NUMBERS = { stages: STAGES, power: MAX_POWER };

const SCENES = {
    drag: {
        w: 222, h: 120,
        cap: '画面の<b>どこでも</b>指でなぞると、機体が<b>同じ分だけ</b>動きます。指を機体に重ねなくてよいです。',
        draw(ctx) {
            drawShip(ctx, 60, 60);
            text(ctx, '→', 98, 60, { size: 20, color: COLORS.gold });
            ctx.globalAlpha = 0.5;
            drawShip(ctx, 132, 60);
            ctx.globalAlpha = 1;
            text(ctx, '○→○', 168, 98, { size: 18, color: COLORS.muted });
            text(ctx, '指', 168, 78, { size: 12, color: COLORS.muted });
        }
    },
    hit: {
        w: 222, h: 110,
        cap: '当たるのは、まん中の<b>小さな光る点</b>だけです。羽は弾に触れても平気です。',
        draw(ctx) {
            ctx.save();
            ctx.translate(111, 52);
            ctx.scale(2.4, 2.4);
            drawShip(ctx, 0, 0);
            drawBullet(ctx, 17, 2);
            ctx.restore();
            text(ctx, 'ここ →', 62, 52, { size: 13, color: COLORS.gold });
        }
    },
    power: {
        w: 222, h: 110,
        cap: `弾は自動で出ます。<b>P</b> を取ると、弾の列が増えます（${MAX_POWER} 段まで）。当たると1段戻ります。`,
        draw(ctx) {
            drawDrop(ctx, 34, 40);
            text(ctx, '→', 66, 40, { size: 18, color: COLORS.gold });
            drawShip(ctx, 130, 80);
            for (const [dx, dy] of [[0, 0], [0, 28], [-12, 8], [12, 8]]) drawShot(ctx, 130 + dx, 22 + dy);
        }
    },
    enemies: {
        w: 222, h: 96,
        cap: '敵は、まっすぐ来るもの、ゆれるもの、<b>突っこんで来る</b>もの、<b>ねらって撃つ</b>もの、<b>輪に撃つ</b>ものがいます。',
        draw(ctx) {
            ['drone', 'weaver', 'dasher', 'turret', 'ring'].forEach((kind, i) => drawEnemy(ctx, kind, 24 + i * 43, 36));
            drawBullet(ctx, 110, 76);
            drawBullet(ctx, 156, 70);
        }
    },
    bosses: {
        w: 290, h: 126,
        cap: `${STAGES} つの面それぞれの終わりに<b>親玉</b>が出ます。弾の形を覚えて、すき間をぬいます。`,
        draw(ctx) {
            BOSSES.forEach((boss, i) => {
                drawBoss(ctx, i + 1, 50 + i * 96, 62);
                text(ctx, boss.name, 50 + i * 96, 115, { size: 10 });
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
    ctx.fillStyle = COLORS.bg;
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
