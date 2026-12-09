/**
 * 遊び方の図：画面と同じ台の描画（render.js の drawTable）を、場面ごとに切り取って描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れ、canvas に描く
 *   場面：launch / flippers / bumper / sling / targets / lanes / drain
 * 点・倍率の数字は、table.js の POINTS・MULT_MAX・BALLS から引く（遊び方の文の数字と食い違わない）
 */

import { BALLS, BUMPERS, FLIPPERS, LANES, MULT_MAX, POINTS } from './table.js';
import { COLORS, drawTable } from './render.js';

const fmt = (n) => n.toLocaleString('en-US');

// 台の上に矢印を描く（点線の軌道）
function arrow(ctx, from, to, color = COLORS.gold) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([7, 6]);
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(to[0] - Math.cos(angle) * 8, to[1] - Math.sin(angle) * 8);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.moveTo(to[0], to[1]);
    ctx.lineTo(to[0] - 12 * Math.cos(angle - 0.45), to[1] - 12 * Math.sin(angle - 0.45));
    ctx.lineTo(to[0] - 12 * Math.cos(angle + 0.45), to[1] - 12 * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

function label(ctx, text, x, y, color = COLORS.gold, size = 15) {
    ctx.save();
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
}

const restAngles = FLIPPERS.map(f => f.rest);
const upAngles = FLIPPERS.map(f => f.up);

/**
 * 場面：crop（台のどこを切り取るか）・scale（表示の倍率）・scene（台の状態）・overlay（矢印や文字）・lines（説明の行）
 */
const SCENES = {
    launch: {
        crop: { x: 300, y: 560, w: 100, h: 180 },
        scale: 0.9,
        scene: { ball: { x: 376, y: 704 }, flippers: restAngles, charge: 0.8 },
        overlay: (ctx) => {
            arrow(ctx, [376, 676], [376, 590]);
            label(ctx, '離す', 346, 618, COLORS.gold, 14);
        },
        lines: () => [
            '<b>長押し</b>（PC は Space）でスプリングが縮み、<b>離す</b>と打ち出します。',
            '長く押すほど強く飛びます。弱すぎると、ボールは通路に戻ります。'
        ]
    },
    flippers: {
        crop: { x: 0, y: 540, w: 360, h: 200 },
        scale: 0.62,
        scene: { ball: { x: 150, y: 590 }, flippers: [upAngles[0], restAngles[1]] },
        overlay: (ctx) => {
            arrow(ctx, [150, 590], [170, 520]);
            label(ctx, '左', 70, 700, COLORS.gold, 24);
            label(ctx, '右', 290, 700, COLORS.text, 24);
        },
        lines: () => [
            '<b>左半分</b>で左、<b>右半分</b>で右のフリッパーが上がります（PC は ← → か Z と /）。'
        ]
    },
    bumper: {
        crop: { x: 70, y: 205, w: 200, h: 160 },
        scale: 0.68,
        scene: { ball: { x: 82, y: 292 }, flippers: restAngles, flash: { bumpers: [0.9, 0, 0] } },
        overlay: (ctx) => {
            arrow(ctx, [90, 300], [112, 262]);
            label(ctx, `+${POINTS.bumper}`, BUMPERS[0].x, BUMPERS[0].y - 34, COLORS.gold, 22);
        },
        lines: () => [`<b>バンパー</b>に当たると強く弾かれて <b>+${POINTS.bumper}</b> 点です。`]
    },
    sling: {
        crop: { x: 20, y: 455, w: 160, h: 150 },
        scale: 0.7,
        scene: { ball: { x: 92, y: 520 }, flippers: restAngles, flash: { slings: [0.8, 0] } },
        overlay: (ctx) => {
            arrow(ctx, [80, 500], [130, 470]);
            label(ctx, `+${POINTS.sling}`, 138, 505, COLORS.gold, 22);
        },
        lines: () => [`<b>スリングショット</b>（赤い三角の斜めの辺）は、ボールを強く弾いて <b>+${POINTS.sling}</b> 点です。`]
    },
    targets: {
        crop: { x: 70, y: 135, w: 230, h: 70 },
        scale: 1.2,
        scene: { ball: { x: 226, y: 196 }, flippers: restAngles, targetsDown: [true, true, true, false, false] },
        overlay: (ctx) => {
            label(ctx, '倒れた板は ×', 140, 196, COLORS.text, 12);
            arrow(ctx, [226, 196], [226, 178]);
        },
        lines: () => [
            `<b>ターゲット</b>は、当てると倒れて <b>+${POINTS.target}</b> 点（倒れた板は点線と ×）です。`,
            `5つ全部を倒すと <b>+${fmt(POINTS.targetsAll)}</b> 点のボーナスで、板が起き上がります。`
        ]
    },
    lanes: {
        crop: { x: 100, y: 22, w: 170, h: 76 },
        scale: 1.5,
        scene: { ball: null, flippers: restAngles, lanes: [true, true, false] },
        overlay: (ctx) => {
            label(ctx, `+${POINTS.lane}`, LANES[0].x, 90, COLORS.gold, 12);
            label(ctx, `+${POINTS.lane}`, LANES[1].x, 90, COLORS.gold, 12);
            label(ctx, 'あと1つ', LANES[2].x, 90, COLORS.text, 12);
        },
        lines: () => [
            `上の<b>レーン</b>を通ると 1つずつ ✓ が付いて <b>+${POINTS.lane}</b> 点。3つそろうと、点が入る<b>倍率が1つ上がります</b>（最大 ×${MULT_MAX}）。`
        ]
    },
    drain: {
        crop: { x: 60, y: 560, w: 260, h: 180 },
        scale: 0.55,
        scene: { ball: { x: 184, y: 664 }, flippers: restAngles },
        overlay: (ctx) => {
            arrow(ctx, [184, 664], [184, 735], COLORS.red);
            label(ctx, '落ちた！', 184, 622, COLORS.red, 24);
        },
        lines: () => [
            `フリッパーの間に落ちると、ボールを1個失います。ボールは全部で <b>${BALLS}個</b>で、全部失うと終わりです。`
        ]
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneSize = (name) => {
    const { crop, scale } = SCENES[name];
    return { width: Math.round(crop.w * scale), height: Math.round(crop.h * scale) };
};

// 場面を canvas に描く（台と同じ drawTable に、切り取りと印を足す）
export function drawScene(name, ctx, pixelRatio = 2) {
    const { crop, scale, scene, overlay } = SCENES[name];
    ctx.save();
    ctx.scale(pixelRatio * scale, pixelRatio * scale);
    ctx.translate(-crop.x, -crop.y);
    ctx.beginPath();
    ctx.rect(crop.x, crop.y, crop.w, crop.h);
    ctx.clip();
    drawTable(ctx, { flippers: restAngles, ...scene });
    overlay(ctx);
    ctx.restore();
}

// 場面の HTML（canvas は、あとで drawScene で描く）
export function sceneHtml(name) {
    const { width, height } = sceneSize(name);
    const caption = SCENES[name].lines().map(line => `<div>${line}</div>`).join('');
    return `<div class="pic"><div class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${width * 2}" height="${height * 2}" style="width:${width}px;height:${height}px" aria-hidden="true"></canvas></div><div class="pic-cap">${caption}</div></div>`;
}

// 遊び方の中の [data-pic] に、場面を入れて描く（ゲームの初期化で1回呼ぶ）
export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-pic]').forEach(slot => {
        const name = slot.dataset.pic;
        if (!SCENES[name]) return;
        slot.innerHTML = sceneHtml(name);
        const canvas = slot.querySelector('canvas');
        const ctx = canvas.getContext('2d');
        if (ctx) drawScene(name, ctx);
    });
}
