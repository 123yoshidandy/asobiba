/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { W, H, SIZES, SHIP_R } from './game.js';

function ship(ctx, x, y, angle, thrust) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = '#f6f8fb';
    ctx.beginPath();
    ctx.moveTo(SHIP_R + 5, 0);
    ctx.lineTo(-SHIP_R, SHIP_R);
    ctx.lineTo(-SHIP_R + 5, 0);
    ctx.lineTo(-SHIP_R, -SHIP_R);
    ctx.closePath();
    ctx.fill();
    if (thrust) {
        ctx.fillStyle = '#ffcf6a';
        ctx.beginPath();
        ctx.moveTo(-SHIP_R - 9, 0);
        ctx.lineTo(-SHIP_R + 1, 4);
        ctx.lineTo(-SHIP_R + 1, -4);
        ctx.fill();
    }
    ctx.restore();
}

function rock(ctx, r, x, y) {
    const radius = SIZES[r.size].r;
    ctx.beginPath();
    r.shape.forEach((k, i) => {
        const a = i * Math.PI * 2 / r.shape.length;
        ctx.lineTo(x + Math.cos(a) * radius * k, y + Math.sin(a) * radius * k);
    });
    ctx.closePath();
    ctx.fillStyle = '#4a5268';
    ctx.fill();
    ctx.strokeStyle = '#c3cbdd';
    ctx.lineWidth = 2;
    ctx.stroke();
}

// 端にかかるものは、反対側にも描く
function wrapped(x, y, radius, draw) {
    for (const dx of [-W, 0, W]) {
        for (const dy of [-H, 0, H]) {
            if (x + dx > -radius && x + dx < W + radius && y + dy > -radius && y + dy < H + radius) draw(x + dx, y + dy);
        }
    }
}

export function drawField(ctx, state, { effects = [], stick = null, blink = true, hint = false } = {}) {
    ctx.fillStyle = '#080c22';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255, 255, 255, .35)';
    for (let i = 0; i < 40; i++) ctx.fillRect((i * 97) % W, (i * 173 + 31) % H, 2, 2);
    for (const r of state.rocks) wrapped(r.x, r.y, 40, (x, y) => rock(ctx, r, x, y));
    ctx.fillStyle = '#ffcf6a';
    for (const b of state.bullets) ctx.fillRect(b.x - 2, b.y - 2, 4, 4);
    const s = state.ship;
    wrapped(s.x, s.y, 20, (x, y) => ship(ctx, x, y, s.angle, state.input.power === 2 && state.input.dir >= 0));
    if (s.safe > 0 && (!blink || Math.floor(s.safe / 8) % 2)) {
        // 当たらない間は、輪で示す
        ctx.strokeStyle = '#9fe3ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 17, 0, Math.PI * 2);
        ctx.stroke();
    }
    for (const e of effects) {
        ctx.strokeStyle = `rgba(255, 207, 106, ${1 - e.age / 20})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 4 + e.age * e.size, 0, Math.PI * 2);
        ctx.stroke();
    }
    if (hint) {
        ctx.fillStyle = '#f6f8fb';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('指をずらすと船が向く。大きくずらすと進む', W / 2, H - 40);
        ctx.fillText('下の「撃つ」は押している間', W / 2, H - 18);
    }
    if (stick) {
        ctx.strokeStyle = 'rgba(255, 255, 255, .5)';
        ctx.lineWidth = 2;
        for (const radius of [12, 36]) {
            ctx.beginPath();
            ctx.arc(stick.x, stick.y, radius, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255, 207, 106, .8)';
        ctx.beginPath();
        ctx.arc(stick.x + stick.dx, stick.y + stick.dy, 9, 0, Math.PI * 2);
        ctx.fill();
    }
}
