/**
 * 遊び方の図：画面と同じ描画の部品（render.js）と、ゲームのルール（game.js）で、場面ごとの小さな絵を作って描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れ、canvas に描く
 *   場面：launch / paddle / bricks / items / lives / combo / stages
 * 数字は、game.js の定数から引く。跳ね返る向きは、ゲームの bounceVector を通して計算する
 */

import {
    BALL_R, COMBO_MAX, COMBO_STEP, ITEMS, ITEM_IDS, MAX_BALLS, MAX_LIVES, SLOW_FRAMES, STAGES, WIDE_FRAMES, FPS, bounceVector
} from './game.js';
import { LEVELS } from './levels.js';
import { COLORS, drawBall, drawBrick, drawItem, drawPaddle, drawThumbnail, label } from './render.js';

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

const brick = (ch, hp = null) => {
    const max = ch === '2' ? 2 : ch === '3' ? 3 : ch === '#' ? 0 : 1;
    return { ch, max, hp: hp ?? max, wall: ch === '#' };
};

/**
 * 場面：size（図の大きさ。論理のピクセル）・draw（描く）・lines（説明の行）
 */
const SCENES = {
    launch: {
        size: { w: 270, h: 140 },
        draw: (ctx) => {
            ['rrrrrrrr', 'oooooooo'].forEach((text, r) => [...text].forEach((ch, c) => drawBrick(ctx, 27 + c * 27, 8 + r * 13, 27, 13, brick(ch))));
            drawPaddle(ctx, 112, 116, 64);
            drawBall(ctx, 112, 109, BALL_R);
            arrow(ctx, [78, 134], [34, 134]);
            arrow(ctx, [146, 134], [190, 134]);
            label(ctx, 'ドラッグで動かす', 215, 112, COLORS.gold, 12);
            ctx.save();
            ctx.strokeStyle = COLORS.gold;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(112, 60, 9, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            label(ctx, 'タップで発射', 112, 80, COLORS.gold, 12);
        },
        lines: () => ['パドルは、マウスや指の位置に付いてきます（キーボードは ← →）。ボールは、<b>タップ</b>（スペース）で打ち出します。']
    },
    paddle: {
        size: { w: 290, h: 130 },
        draw: (ctx) => {
            const width = 150;
            const cx = 145;
            const y = 100;
            drawPaddle(ctx, cx, y, width);
            [[-0.9, '左'], [0, 'まん中'], [0.9, '右']].forEach(([offset, name]) => {
                const x = cx + offset * (width / 2);
                const { vx, vy } = bounceVector(offset, 52);
                drawBall(ctx, x, y - BALL_R, BALL_R);
                arrow(ctx, [x, y - BALL_R - 8], [x + vx * 0.9, y - BALL_R - 8 + vy * 0.9], COLORS.gold);
                label(ctx, name, x, y + 24, COLORS.text, 12);
            });
        },
        lines: () => ['ボールは、パドルの<b>当たった場所</b>で、跳ね返る角度が変わります。真ん中は真上へ、端に近いほど、横へ大きく。']
    },
    bricks: {
        size: { w: 290, h: 100 },
        draw: (ctx) => {
            const kinds = [
                [brick('r'), '1 回'],
                [brick('2'), '2 回'],
                [brick('2', 1), 'あと 1 回'],
                [brick('3'), '3 回'],
                [brick('#'), '壊れない']
            ];
            kinds.forEach(([item, text], i) => {
                const x = 6 + i * 56;
                drawBrick(ctx, x, 22, 52, 26, item);
                label(ctx, text, x + 26, 66, COLORS.text, 11);
            });
            label(ctx, '色は飾り。模様で見分けられます', 145, 90, COLORS.muted, 11);
        },
        lines: () => ['ブロックは、<b>当てた回数</b>で壊れます。当たるたびにひびが入ります。<b>壁</b>は壊れません。']
    },
    items: {
        size: { w: 290, h: 142 },
        draw: (ctx) => {
            ITEM_IDS.forEach((kind, i) => {
                const y = 18 + i * 34;
                drawItem(ctx, 36, y, kind, 48, 24);
                label(ctx, `${ITEMS[kind].label}：${ITEMS[kind].note}`, 70, y, COLORS.text, 12, 'left');
            });
        },
        lines: () => ['壊したブロックから、ときどき<b>アイテム</b>が落ちてきます。パドルで受けると効きます。']
    },
    lives: {
        size: { w: 250, h: 130 },
        draw: (ctx) => {
            drawPaddle(ctx, 70, 86, 64);
            drawBall(ctx, 150, 60, BALL_R, [-6, -9]);
            arrow(ctx, [150, 70], [150, 116], COLORS.red);
            label(ctx, '落とすと…', 195, 100, COLORS.red, 12);
            [0, 1, 2].forEach(i => {
                ctx.save();
                ctx.globalAlpha = i === 2 ? 0.3 : 1;
                drawItem(ctx, 148 + i * 34, 20, 'life', 30, 15);
                ctx.restore();
            });
            label(ctx, 'ライフ −1', 80, 20, COLORS.gold, 12);
        },
        lines: () => [`ボールを下に落とすと、ライフが 1 つ減ります。ライフがなくなると、ゲームオーバー（最大 ${MAX_LIVES}）。`]
    },
    combo: {
        size: { w: 290, h: 96 },
        draw: (ctx) => {
            for (let i = 0; i < COMBO_MAX; i++) {
                const x = 4 + i * 71;
                const from = i * COMBO_STEP + 1;
                ctx.save();
                ctx.fillStyle = 'rgba(255, 255, 255, .08)';
                ctx.strokeStyle = 'rgba(255, 255, 255, .25)';
                ctx.beginPath();
                ctx.roundRect(x, 8, 66, 56, 8);
                ctx.fill();
                ctx.stroke();
                ctx.restore();
                label(ctx, `×${i + 1}`, x + 33, 28, COLORS.gold, 18);
                label(ctx, i === COMBO_MAX - 1 ? `${from} 個〜` : `${from}〜${from + COMBO_STEP - 1} 個`, x + 33, 51, COLORS.text, 11);
            }
            label(ctx, 'パドルに戻ると、1 個目から数え直し', 145, 82, COLORS.muted, 11);
        },
        lines: () => [`パドルに戻らないまま、ブロックに当て続けると、<b>${COMBO_STEP} 個</b>ごとに点の倍率が上がります（最大 ×${COMBO_MAX}）。`]
    },
    stages: {
        size: { w: 290, h: 112 },
        draw: (ctx) => {
            LEVELS.forEach((level, i) => {
                const col = i % 5;
                const row = Math.floor(i / 5);
                const x = 8 + col * 57;
                const y = 6 + row * 54;
                drawThumbnail(ctx, level.rows, x, y, 5);
                label(ctx, `${i + 1}`, x + 25, y + 40, COLORS.text, 12);
            });
        },
        lines: () => [`ステージは全部で <b>${STAGES} 面</b>。全部壊すとクリアで、次のステージへ進みます。`]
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
    stages: STAGES,
    wideSec: WIDE_FRAMES / FPS,
    slowSec: SLOW_FRAMES / FPS,
    comboStep: COMBO_STEP,
    comboMax: COMBO_MAX,
    maxBalls: MAX_BALLS,
    maxLives: MAX_LIVES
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
