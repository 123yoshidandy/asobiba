/**
 * 遊び方の図：画面と同じ盤の描画（render.js）と、ゲームのルール（game.js）で、場面ごとの小さな盤を作って描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れ、canvas に描く
 *   場面：goal / turn / foods / warp / rocks / swipe
 * 点・秒・個数の数字は、game.js の定数から引く。食べたあと・壁を越えたあと・ぶつかったあとの盤は、ゲームを実際に進めて作る
 */

import {
    FOOD_GROW, FOOD_POINTS, FOODS_PER_LEVEL, FPS, GOLD_FRAMES, ROCKS_PER_LEVEL, SHRINK_AMOUNT, SHRINK_FRAMES, START_ROCKS,
    createGame, currentInterval, step
} from './game.js';
import { COLORS, FONT, drawField, drawFood, sceneOf } from './render.js';

function label(ctx, text, x, y, color = COLORS.gold, size = 12) {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
}

function arrow(ctx, from, to, color = COLORS.gold) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(to[0] - Math.cos(angle) * 7, to[1] - Math.sin(angle) * 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(to[0], to[1]);
    ctx.lineTo(to[0] - 11 * Math.cos(angle - 0.45), to[1] - 11 * Math.sin(angle - 0.45));
    ctx.lineTo(to[0] - 11 * Math.cos(angle + 0.45), to[1] - 11 * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function cross(ctx, x, y, color = COLORS.red, r = 8) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
    ctx.restore();
}

// 図用のゲーム（待ちなし）
const gameFor = (mode, options) => createGame(1, mode, 'normal', { countdown: 0, ...options });
const body = (headX, y, length, dx = -1) => Array.from({ length }, (_, i) => ({ x: headX + dx * i, y }));

// 盤の一部（view）を、(x, y) に 1 マス cell の大きさで描く
function field(ctx, game, { x, y, cell, view, extra = {} }) {
    drawField(ctx, { x, y, cell, view, ...sceneOf(game), calm: true, ...extra });
}

// 食べるまで進める（エサに着くまでの、最大のフレーム数まで）
function runUntil(game, done, limit = 600) {
    for (let i = 0; i < limit && !done(game); i++) step(game);
    return game;
}

/**
 * 場面：size（図の大きさ。論理のピクセル）・draw（描く）・lines（説明の行）
 */
const SCENES = {
    goal: {
        size: { w: 300, h: 100 },
        draw: (ctx) => {
            const view = { x0: 1, y0: 0, w: 9, h: 5 };
            const before = gameFor('classic', { snake: body(5, 2, 3), dir: 'right', food: { x: 8, y: 2 } });
            // 食べたあとに出る次のエサが、図の中に入るシードを選ぶ
            let after = null;
            for (let seed = 1; seed < 80 && !after; seed++) {
                const g = createGame(seed, 'classic', 'normal', { countdown: 0, snake: body(5, 2, 3), dir: 'right', food: { x: 8, y: 2 } });
                runUntil(g, (game) => game.eaten >= 1);
                const apple = g.foods[0];
                if (apple && apple.x >= view.x0 && apple.x < view.x0 + view.w && apple.y < view.h && apple.y !== 2) after = g;
            }
            after ??= runUntil(gameFor('classic', { snake: body(5, 2, 3), dir: 'right', food: { x: 8, y: 2 } }), (game) => game.eaten >= 1);
            field(ctx, before, { x: 5, y: 8, cell: 14, view });
            field(ctx, after, { x: 169, y: 8, cell: 14, view });
            arrow(ctx, [138, 43], [164, 43]);
            label(ctx, '食べる', 151, 28, COLORS.gold, 11);
            label(ctx, '長さ 3', 68, 90, COLORS.text, 11);
            label(ctx, `長さ ${after.snake.length}・+${FOOD_POINTS.apple}`, 232, 90, COLORS.gold, 11);
        },
        lines: () => ['エサを食べると、ヘビの体が伸びます。']
    },
    turn: {
        size: { w: 250, h: 120 },
        draw: (ctx) => {
            const game = gameFor('classic', { snake: body(4, 2, 4), dir: 'right', food: { x: 6, y: 0 } });
            field(ctx, game, { x: 5, y: 5, cell: 22, view: { x0: 0, y0: 0, w: 10, h: 5 } });
            // 頭は (4, 2)。マスの中心は x = 5 + 4.5 * 22, y = 5 + 2.5 * 22
            const hx = 5 + 4.5 * 22;
            const hy = 5 + 2.5 * 22;
            arrow(ctx, [hx, hy - 16], [hx, hy - 46], COLORS.gold);
            arrow(ctx, [hx, hy + 16], [hx, hy + 38], COLORS.gold);
            cross(ctx, 5 + 1.5 * 22, hy, COLORS.red, 9);
            label(ctx, '曲がれる', hx + 50, hy - 36, COLORS.gold, 11);
            label(ctx, '真後ろへは', 5 + 1.5 * 22, hy + 25, COLORS.red, 11);
            label(ctx, '戻れない', 5 + 1.5 * 22, hy + 39, COLORS.red, 11);
        },
        lines: () => ['向きは、上下左右へ変えられます。真後ろへは、すぐに引き返せません。']
    },
    foods: {
        size: { w: 290, h: 130 },
        draw: (ctx) => {
            const items = [
                ['apple', 'ふつう', `${FOOD_POINTS.apple} 点`, `+${FOOD_GROW.apple}`, COLORS.text, 1],
                ['gold', '金', `${FOOD_POINTS.gold} 点`, `+${FOOD_GROW.gold}`, COLORS.gold, 0.7],
                ['shrink', '短くなる実', `${FOOD_POINTS.shrink} 点`, `−${SHRINK_AMOUNT}`, '#b8c8ff', 0.7]
            ];
            items.forEach(([kind, name, points, change, color, ratio], i) => {
                const cx = 48 + i * 97;
                drawFood(ctx, kind, cx, 38, 52, { ratio, frame: 0, calm: true });
                label(ctx, name, cx, 76, color, 12);
                label(ctx, points, cx, 94, COLORS.text, 11);
                label(ctx, `体 ${change}`, cx, 112, COLORS.muted, 11);
            });
        },
        lines: () => [
            `金のエサは <b>${GOLD_FRAMES / FPS}</b> 秒、短くなる実は <b>${SHRINK_FRAMES / FPS}</b> 秒で消えます。まわりの輪が残りの時間です。`,
            '得点には、どれもレベルをかけます。'
        ]
    },
    warp: {
        size: { w: 270, h: 96 },
        draw: (ctx) => {
            const game = gameFor('warp', { snake: body(15, 1, 3), dir: 'right', food: { x: 6, y: 1 } });
            runUntil(game, (g) => g.snake[0].x === 0, Math.ceil(currentInterval(game)) + 2);
            field(ctx, game, { x: 7, y: 20, cell: 16, view: { x0: 0, y0: 0, w: 16, h: 3 } });
            // 右の端から出た分が、左の端から出てくる
            label(ctx, '頭は左の端から', 52, 10, COLORS.gold, 11);
            label(ctx, '体はまだ右の端', 212, 10, COLORS.gold, 11);
        },
        lines: () => ['ワープでは、壁がなく、点線の枠の外へ出ると、反対側から出てきます。']
    },
    rocks: {
        size: { w: 250, h: 120 },
        draw: (ctx) => {
            const game = gameFor('rocks', {
                snake: body(4, 2, 3), dir: 'right', food: { x: 8, y: 4 },
                rocks: [{ x: 7, y: 2 }, { x: 2, y: 0 }, { x: 9, y: 0 }, { x: 4, y: 4 }]
            });
            runUntil(game, (g) => g.phase === 'over');
            field(ctx, game, { x: 5, y: 5, cell: 22, view: { x0: 0, y0: 0, w: 10, h: 5 } });
            label(ctx, '岩にぶつかると終わり', 125, 108, COLORS.red, 12);
        },
        lines: () => [`障害物では、はじめに岩が ${START_ROCKS} つ。レベルが上がるごとに ${ROCKS_PER_LEVEL} つ増えます。`]
    },
    swipe: {
        size: { w: 250, h: 150 },
        draw: (ctx) => {
            const game = gameFor('classic', { snake: body(5, 8, 5), dir: 'right', food: { x: 5, y: 5 } });
            field(ctx, game, { x: 5, y: 5, cell: 20, view: { x0: 1, y0: 4, w: 10, h: 6 } });
            // 指でなぞる：右へ進むヘビに、上へのなぞり
            const fx = 5 + 5.5 * 20 + 40;
            const fy = 5 + 4.5 * 20 + 6;
            ctx.save();
            ctx.strokeStyle = COLORS.gold;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(fx, fy, 9, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            arrow(ctx, [fx, fy - 12], [fx, fy - 52], COLORS.gold);
            label(ctx, '上になぞる', fx + 2, fy + 22, COLORS.gold, 11);
            label(ctx, '上へ曲がる', 40, 134, COLORS.text, 11);
        },
        lines: () => ['盤を指でなぞった向きへ曲がります。指を離さず、続けてなぞれます。']
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneSize = (name) => SCENES[name].size;

// 場面を canvas に描く
export function drawScene(name, ctx, pixelRatio = 2) {
    ctx.save();
    ctx.scale(pixelRatio, pixelRatio);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, SCENES[name].size.w, SCENES[name].size.h);
    SCENES[name].draw(ctx);
    ctx.restore();
}

// 場面の HTML（canvas は、あとで drawScene で描く）
export function sceneHtml(name) {
    const { w, h } = SCENES[name].size;
    const caption = SCENES[name].lines().map(line => `<div>${line}</div>`).join('');
    return `<div class="pic"><div class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;height:${h}px" aria-hidden="true"></canvas></div><div class="pic-cap">${caption}</div></div>`;
}

// 遊び方の文の中の数字（ゲームの定数から）
export const HELP_NUMBERS = {
    perLevel: FOODS_PER_LEVEL,
    apple: FOOD_POINTS.apple,
    appleGrow: FOOD_GROW.apple,
    gold: FOOD_POINTS.gold,
    goldGrow: FOOD_GROW.gold,
    goldSeconds: GOLD_FRAMES / FPS,
    shrink: FOOD_POINTS.shrink,
    shrinkAmount: SHRINK_AMOUNT,
    shrinkSeconds: SHRINK_FRAMES / FPS,
    startRocks: START_ROCKS,
    rocksPerLevel: ROCKS_PER_LEVEL
};

// 遊び方の中の [data-pic] に、場面を入れて描く。[data-num] には定数の数字を入れる（ゲームの初期化で1回呼ぶ）
export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-num]').forEach(span => {
        const value = HELP_NUMBERS[span.dataset.num];
        if (value !== undefined) span.textContent = String(value);
    });
    root.querySelectorAll('[data-pic]').forEach(slot => {
        const name = slot.dataset.pic;
        if (!SCENES[name]) return;
        slot.innerHTML = sceneHtml(name);
        const canvas = slot.querySelector('canvas');
        const ctx = canvas.getContext('2d');
        if (ctx) drawScene(name, ctx);
    });
}
