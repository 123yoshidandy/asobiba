/**
 * 足場と人形を canvas に描く
 */

import { W, VIEW, platformX } from './game.js';

export const H = VIEW;

function bar(ctx, x, y, w, h, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
}

const dot = (ctx, x, y, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};

function drawDoll(ctx, x, y, vy) {
    const stretch = vy > 1 ? 1.4 : 0;
    ctx.fillStyle = '#20263a';
    ctx.fillRect(x - 3.2, y - 2.6 - stretch, 2, 2.6 + stretch);
    ctx.fillRect(x + 1.2, y - 2.6 - stretch, 2, 2.6 + stretch);
    bar(ctx, x - 4, y - 8 - stretch, 8, 6, '#ff7a6b');
    dot(ctx, x, y - 11 - stretch, 4.6, '#ffd95a');
    dot(ctx, x - 1.7, y - 11.6 - stretch, 0.8, '#20263a');
    dot(ctx, x + 1.7, y - 11.6 - stretch, 0.8, '#20263a');
}

export function draw(ctx, state) {
    const sy = (y) => H - (y - state.camera);
    // 高いほど、空が暗くなる
    const high = Math.min(1, Math.max(0, state.camera) / 1500);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, `rgb(${Math.round(70 - 58 * high)}, ${Math.round(140 - 122 * high)}, ${Math.round(210 - 150 * high)})`);
    sky.addColorStop(1, `rgb(${Math.round(150 - 110 * high)}, ${Math.round(200 - 140 * high)}, ${Math.round(235 - 110 * high)})`);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // 10m ごとの目盛り
    ctx.font = 'bold 4px sans-serif';
    ctx.textAlign = 'left';
    for (let m = Math.max(1, Math.ceil(state.camera / 100)) * 100; m < state.camera + H; m += 100) {
        ctx.fillStyle = 'rgba(255, 255, 255, .3)';
        ctx.fillRect(0, sy(m), W, 0.4);
        ctx.fillText(`${m / 10}m`, 2, sy(m) - 1.5);
    }
    for (const p of state.platforms) {
        if (p.broken && state.tick - p.broken > 30) continue;
        const x = platformX(p, state.tick) - p.w / 2;
        const y = sy(p.y);
        if (p.broken) {
            const fall = (state.tick - p.broken) * 0.5;
            bar(ctx, x, y + fall, p.w / 2 - 1, 3, '#a9713f');
            bar(ctx, x + p.w / 2 + 1, y + fall * 1.3, p.w / 2 - 1, 3, '#a9713f');
            continue;
        }
        bar(ctx, x, y, p.w, 3.6, p.kind === 'moving' ? '#8fd0ff' : p.kind === 'break' ? '#c48a52' : '#6fe08a');
        if (p.kind === 'break') {
            ctx.strokeStyle = '#4a2c12';
            ctx.lineWidth = 0.6;
            ctx.beginPath();
            ctx.moveTo(x + p.w / 2 - 1, y);
            ctx.lineTo(x + p.w / 2 + 1.5, y + 1.8);
            ctx.lineTo(x + p.w / 2 - 0.5, y + 3.6);
            ctx.stroke();
        }
        if (p.spring) {
            ctx.strokeStyle = '#e8eef8';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(x + p.w / 2 - 3, y);
            for (let i = 1; i <= 4; i++) ctx.lineTo(x + p.w / 2 + (i % 2 ? 3 : -3), y - i);
            ctx.stroke();
            bar(ctx, x + p.w / 2 - 4, y - 6, 8, 1.8, '#ff5a7a');
        }
    }
    // 端をまたぐときは、反対側にも描く
    for (const shift of [-W, 0, W]) drawDoll(ctx, state.x + shift, sy(state.y), state.vy);
}
