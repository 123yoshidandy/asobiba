/**
 * 水そうを canvas に描く（上から見る）
 */

import { POOL, RADIUS, KINDS, paperLeft } from './game.js';

export const W = POOL.w;
export const H = POOL.h;

export function drawFish(ctx, fish, tick = 0) {
    const { r, color } = KINDS[fish.kind];
    const angle = Math.atan2(fish.vy, fish.vx);
    const wag = Math.sin(tick * 0.2 + fish.id) * r * 0.25;
    ctx.save();
    ctx.translate(fish.x, fish.y);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, 0);
    ctx.lineTo(-r * 1.35, -r * 0.6 + wag);
    ctx.lineTo(-r * 1.05, wag);
    ctx.lineTo(-r * 1.35, r * 0.6 + wag);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.85, r * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    if (fish.kind === 'pied') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.ellipse(-r * 0.1, 0, r * 0.35, r * 0.3, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    // 目（出目金は飛び出している）
    const eye = fish.kind === 'black' ? r * 0.45 : r * 0.24;
    for (const side of [-1, 1]) {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(r * 0.45, side * eye, r * 0.17, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#10101a';
        ctx.beginPath();
        ctx.arc(r * 0.5, side * eye, r * 0.09, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}

// 紙の輪。水の外では薄く、傷むほど穴が増える
function drawPoi(ctx, state) {
    const { x, y } = state.poi;
    const left = paperLeft(state);
    ctx.globalAlpha = state.input.down ? 1 : 0.35;
    ctx.fillStyle = 'rgba(255, 252, 235, .42)';
    ctx.beginPath();
    ctx.arc(x, y, RADIUS, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(20, 90, 120, .85)';
    const holes = Math.floor((1 - left) * 7);
    for (let i = 0; i < holes; i++) {
        const a = i * 2.4;
        const d = RADIUS * (0.25 + (i % 3) * 0.2);
        ctx.beginPath();
        ctx.arc(x + Math.cos(a) * d, y + Math.sin(a) * d, 1 + (i % 2), 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = left > 0.5 ? '#ff7ab8' : left > 0.25 ? '#ffd166' : '#ff4d4d';
    ctx.beginPath();
    ctx.arc(x, y, RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(x + RADIUS * 0.72, y + RADIUS * 0.72);
    ctx.lineTo(x + RADIUS * 1.6, y + RADIUS * 1.6);
    ctx.stroke();
    ctx.globalAlpha = 1;
}

export function draw(ctx, state) {
    const water = ctx.createLinearGradient(0, 0, 0, H);
    water.addColorStop(0, '#2a93ad');
    water.addColorStop(1, '#14617f');
    ctx.fillStyle = water;
    ctx.fillRect(0, 0, W, H);
    for (const fish of state.fish) drawFish(ctx, fish, state.tick);
    drawPoi(ctx, state);
    // 紙の残り
    ctx.fillStyle = 'rgba(0, 0, 0, .35)';
    ctx.fillRect(4, 3, W - 8, 3);
    ctx.fillStyle = paperLeft(state) > 0.25 ? '#fff6d8' : '#ff6b5c';
    ctx.fillRect(4, 3, (W - 8) * paperLeft(state), 3);
}
