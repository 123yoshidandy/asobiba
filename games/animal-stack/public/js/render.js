/**
 * 描画（canvas。ゲーム画面も遊び方の図も同じ部品）。座標は y が上の世界で、呼ぶ側が setView で合わせる
 */

import { ANIMALS, PLATFORM_HALF } from './animals.js';

export const COLORS = { bg: '#10303a', bg2: '#1f5560', text: '#effaf5', muted: '#a8cbc2', gold: '#ffc857', red: '#ff6b5e', ink: '#1b2a30', wood: '#b07a4a' };

// 表示の上の「cm」
export const toCm = (height) => Math.round(height / 5);

export function label(ctx, text, x, y, color = COLORS.text, size = 13, align = 'center') {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
}

function polygon(ctx, v) {
    ctx.beginPath();
    v.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
}

/**
 * 動物を、画面の座標で描く。map(x, y) は世界の座標を画面の座標にする関数
 * 先に全部の面の縁を太く描いてから塗ると、組の外側だけが輪郭になる
 */
export function drawAnimal(ctx, body, kind, map, { alpha = 1, outline = COLORS.ink } = {}) {
    const animal = ANIMALS[kind];
    const parts = body.world.map(p => p.v.map(([x, y]) => map(x, y)));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = outline;
    for (const v of parts) { polygon(ctx, v); ctx.stroke(); }
    ctx.fillStyle = animal.color;
    for (const v of parts) { polygon(ctx, v); ctx.fill(); }
    const [ex, ey] = animal.eye;
    const eye = map(body.x + body.c * ex - body.s * ey, body.y + body.s * ex + body.c * ey);
    const unit = Math.abs(map(1, 0)[0] - map(0, 0)[0]);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(eye[0], eye[1], 4.2 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = COLORS.ink;
    ctx.beginPath();
    ctx.arc(eye[0], eye[1], 2.2 * unit, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

// 台と、高さの目盛り（10cm ごと）
export function drawStage(ctx, map, width, height) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, .1)';
    ctx.lineWidth = 1;
    for (let y = 50; map(0, y)[1] > 0; y += 50) {
        const sy = map(0, y)[1];
        if (sy > height) continue;
        ctx.beginPath();
        ctx.moveTo(0, sy);
        ctx.lineTo(width, sy);
        ctx.stroke();
        label(ctx, `${toCm(y)}cm`, 6, sy - 8, COLORS.muted, 11, 'left');
    }
    const [left, top] = map(-PLATFORM_HALF, 0);
    const [right, bottom] = map(PLATFORM_HALF, -28);
    ctx.fillStyle = COLORS.wood;
    ctx.fillRect(left, top, right - left, bottom - top);
    ctx.fillStyle = 'rgba(255, 255, 255, .25)';
    ctx.fillRect(left, top, right - left, 4);
    ctx.fillStyle = '#7d5433';
    ctx.fillRect(left + (right - left) * 0.4, bottom, (right - left) * 0.2, Math.max(0, height - bottom));
    ctx.restore();
}
