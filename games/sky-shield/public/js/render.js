/**
 * 夜の町と空を canvas に描く
 */

import { W, H, GROUND, LAUNCHER, HOUSES, blastRadius } from './game.js';

const dot = (ctx, x, y, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};

function line(ctx, x1, y1, x2, y2, color, width) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
}

function house(ctx, x, i, alive) {
    if (!alive) {
        ctx.fillStyle = '#4a4668';
        ctx.fillRect(x - 5, GROUND - 2, 3, 2);
        ctx.fillRect(x, GROUND - 3, 4, 3);
        return;
    }
    const wall = ['#8fd0ff', '#ffb3a6', '#b8eaa0'][i % 3];
    ctx.fillStyle = wall;
    ctx.fillRect(x - 4.5, GROUND - 7, 9, 7);
    ctx.fillStyle = '#d0605a';
    ctx.beginPath();
    ctx.moveTo(x - 5.8, GROUND - 7);
    ctx.lineTo(x, GROUND - 12);
    ctx.lineTo(x + 5.8, GROUND - 7);
    ctx.fill();
    ctx.fillStyle = '#ffe9a0';
    ctx.fillRect(x - 3, GROUND - 5, 2.4, 2.4);
    ctx.fillRect(x + 0.8, GROUND - 5, 2.4, 2.4);
}

export function draw(ctx, state) {
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#080720');
    sky.addColorStop(1, '#2d2862');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    // 星（置き方は固定）
    for (let i = 0; i < 40; i++) dot(ctx, (i * 37 + 11) % 100, (i * 53 + 7) % 108, i % 7 ? 0.3 : 0.55, 'rgba(255, 255, 255, .6)');
    ctx.fillStyle = '#17142f';
    ctx.fillRect(0, GROUND, W, H - GROUND);
    HOUSES.forEach((x, i) => house(ctx, x, i, state.houses[i]));
    // 打ち上げ台
    ctx.fillStyle = '#c9c4ee';
    ctx.fillRect(LAUNCHER.x - 2, LAUNCHER.y, 4, GROUND - LAUNCHER.y);
    ctx.fillRect(LAUNCHER.x - 6, GROUND - 3, 12, 3);
    for (const shot of state.shots) {
        line(ctx, shot.x - shot.vx * 4, shot.y - shot.vy * 4, shot.x, shot.y, 'rgba(255, 230, 160, .6)', 1);
        dot(ctx, shot.x, shot.y, 1.2, '#fff4cc');
        line(ctx, shot.tx - 2, shot.ty - 2, shot.tx + 2, shot.ty + 2, 'rgba(255, 255, 255, .55)', 0.6);
        line(ctx, shot.tx - 2, shot.ty + 2, shot.tx + 2, shot.ty - 2, 'rgba(255, 255, 255, .55)', 0.6);
    }
    for (const m of state.meteors) {
        line(ctx, m.x - m.vx * 45, m.y - m.vy * 45, m.x, m.y, 'rgba(255, 110, 90, .55)', 1.2);
        dot(ctx, m.x, m.y, 2.2, m.split ? '#ff6bd5' : '#ff6b5c');
        dot(ctx, m.x, m.y, 1, '#ffe9a0');
    }
    for (const b of state.blasts) {
        const r = blastRadius(b);
        dot(ctx, b.x, b.y, r, 'rgba(255, 180, 90, .45)');
        dot(ctx, b.x, b.y, r * 0.55, 'rgba(255, 240, 190, .75)');
    }
    // 残りの弾
    ctx.fillStyle = '#fff4cc';
    for (let i = 0; i < state.ammo; i++) ctx.fillRect(3 + (i % 32) * 3, GROUND + 4 + Math.floor(i / 32) * 3.5, 1.6, 2.6);
}
