/**
 * 遊び方の図：盤と同じ描画（render.js）で小さな場面を描く
 *   場面：walk（1手ずつ） / sight（見える範囲） / enemies（敵） / items（道具） / stairs（階段と宝）
 */

import { ENEMIES, ITEMS, FLOORS, LEAP_RANGE } from './game.js';
import { COLORS, drawArt, drawTile, text } from './render.js';

export const HELP_NUMBERS = { floors: FLOORS, leap: LEAP_RANGE };

const CELL = 30;

// rows の文字：# 壁、. 床、? 見えない
function board(ctx, rows, x = 6, y = 6, cell = CELL) {
    rows.forEach((line, j) => [...line].forEach((ch, i) => {
        if (ch !== '?') drawTile(ctx, ch !== '#', x + i * cell, y + j * cell, cell);
    }));
}

const at = (ctx, name, i, j) => drawArt(ctx, name, 6 + i * CELL, 6 + j * CELL, CELL);

const names = (table, kinds) => kinds.map(k => table[k].name);

function row(ctx, table, kinds) {
    names(table, kinds).forEach((name, i) => {
        const x = 8 + (i % 3) * 94;
        const y = 4 + Math.floor(i / 3) * 56;
        drawArt(ctx, kinds[i], x + 30, y, 34);
        text(ctx, name, x + 47, y + 45, { size: 10 });
    });
}

const SCENES = {
    walk: {
        w: 222, h: 102,
        cap: '自分が<b>1歩</b>動くと、敵も<b>1歩</b>動きます。となりの敵の方へ進むと攻撃です。',
        draw(ctx) {
            board(ctx, ['#######', '.......', '#######']);
            at(ctx, 'hero', 1, 1);
            at(ctx, 'rat', 4, 1);
            text(ctx, '→', 6 + CELL * 2.5, 6 + CELL * 1.5, { size: 20, color: COLORS.gold });
            text(ctx, '←', 6 + CELL * 3.5, 6 + CELL * 1.5, { size: 20, color: COLORS.red });
        }
    },
    sight: {
        w: 222, h: 162,
        cap: '見えるのは、<b>部屋の中</b>なら部屋全体、<b>通路</b>では周り1マスだけです。',
        draw(ctx) {
            board(ctx, ['#####??', '#...#??', '#.....?', '#...#??', '#####??']);
            at(ctx, 'hero', 2, 2);
            at(ctx, 'bat', 3, 1);
            text(ctx, '？', 6 + CELL * 6.5, 6 + CELL * 2.5, { size: 20, color: COLORS.muted });
        }
    },
    enemies: {
        w: 290, h: 116,
        cap: 'よろい虫は<b>固くて遅い</b>、火ふきとかげは<b>まっすぐ先</b>へ火を吹き、影は<b>壁をすり抜け</b>ます。',
        draw(ctx) { row(ctx, ENEMIES, ['rat', 'bat', 'beetle', 'lizard', 'shade', 'warden']); }
    },
    items: {
        w: 290, h: 172,
        cap: '道具は上を歩くと拾います。<b>持ち物</b>から使います。武器と盾は、強ければその場で装備します。',
        draw(ctx) { row(ctx, ITEMS, ['heal', 'power', 'knife', 'fire', 'sleep', 'warp', 'map', 'leap']); }
    },
    stairs: {
        w: 222, h: 102,
        cap: `階段に乗って<b>下りる</b>を押します。地下 <b>${FLOORS} 階</b>の番人を倒して、宝の箱を開ければ成功です。`,
        draw(ctx) {
            board(ctx, ['#######', '.......', '#######']);
            at(ctx, 'hero', 0, 1);
            at(ctx, 'stairs', 2, 1);
            at(ctx, 'warden', 4, 1);
            at(ctx, 'chest', 6, 1);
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
