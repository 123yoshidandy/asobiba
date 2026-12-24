/**
 * 台を canvas に描く。正面から少し見下ろして、奥を右上にずらす。下の小さい図は、横から見た奥行き
 */

import { FIELD, CHUTE, KINDS } from './game.js';

const SLANT = 0.3;
const DEPTH = 0.75;
export const W = 132;
export const H = 122;
export const SIDE_W = 100;
export const SIDE_H = 34;

const px = (x, y) => 4 + x + y * SLANT;
const py = (y, z) => H - 6 - y * DEPTH - z;

function quad(ctx, points, fill) {
    ctx.beginPath();
    points.forEach(([x, y, z], i) => (i ? ctx.lineTo(px(x, y), py(y, z)) : ctx.moveTo(px(x, y), py(y, z))));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
}

const disc = (ctx, x, y, rx, ry, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
};

// 景品。重心の側に、重そうな部分（頭・おもり・ふた）を描く
export function drawPrize(ctx, prize) {
    const { r, h, color } = KINDS[prize.kind];
    const x = px(prize.x, prize.y);
    const y = py(prize.y, prize.z);
    const hx = px(prize.x + prize.ox, prize.y + prize.oy);
    const hy = py(prize.y + prize.oy, prize.z + h * 0.75);
    if (prize.kind === 'box') {
        const [x0, x1, y0, y1] = [prize.x - r * 0.8, prize.x + r * 0.8, prize.y - r * 0.8, prize.y + r * 0.8];
        const z = prize.z;
        quad(ctx, [[x0, y0, z], [x1, y0, z], [x1, y0, z + h], [x0, y0, z + h]], '#5fae58');
        quad(ctx, [[x1, y0, z], [x1, y1, z], [x1, y1, z + h], [x1, y0, z + h]], '#4a8c45');
        quad(ctx, [[x0, y0, z + h], [x1, y0, z + h], [x1, y1, z + h], [x0, y1, z + h]], color);
        disc(ctx, hx, py(prize.y + prize.oy, z + h), r * 0.35, r * 0.25, '#e8615a');
        return;
    }
    if (prize.kind === 'star') {
        ctx.fillStyle = color;
        ctx.beginPath();
        for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + i * Math.PI / 5;
            const d = i % 2 ? r * 0.5 : r * 1.05;
            ctx.lineTo(x + Math.cos(a) * d, y - h * 0.6 + Math.sin(a) * d);
        }
        ctx.fill();
        disc(ctx, hx, hy, 1.6, 1.6, '#c98a10');
        return;
    }
    if (prize.kind === 'candy') {
        disc(ctx, x, y - h * 0.5, r * 0.85, h * 0.6, color);
        disc(ctx, hx, y - h * 0.6, r * 0.35, h * 0.3, '#ffd3e6');
        return;
    }
    disc(ctx, x, y - h * 0.45, r * 0.85, h * 0.5, color);
    if (prize.kind === 'ball') {
        disc(ctx, hx, hy + 1, r * 0.4, r * 0.3, '#ffffff');
        return;
    }
    disc(ctx, hx - r * 0.32, hy - r * 0.38, r * 0.2, r * 0.2, '#a5713a');
    disc(ctx, hx + r * 0.32, hy - r * 0.38, r * 0.2, r * 0.2, '#a5713a');
    disc(ctx, hx, hy, r * 0.5, r * 0.45, '#dca565');
    disc(ctx, hx - 1.6, hy - 0.8, 0.7, 0.7, '#2a1a0c');
    disc(ctx, hx + 1.6, hy - 0.8, 0.7, 0.7, '#2a1a0c');
    disc(ctx, hx, hy + 1.3, 1.6, 1.1, '#f4ddbb');
}

function drawClaw(ctx, claw) {
    const x = px(claw.x, claw.y);
    const y = py(claw.y, claw.z);
    const spread = 2.5 + claw.open * 4.5;
    ctx.strokeStyle = '#cfd6e6';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(x, py(claw.y, FIELD.top + 14));
    ctx.lineTo(x, y - 8);
    ctx.stroke();
    ctx.lineWidth = 1.7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (const side of [-1, 1]) {
        ctx.moveTo(x, y - 8);
        ctx.lineTo(x + side * spread, y - 3);
        ctx.lineTo(x + side * spread * 0.55, y + 3);
    }
    ctx.stroke();
    disc(ctx, x, y - 8, 3, 2.2, '#e8615a');
}

export function draw(ctx, state) {
    ctx.clearRect(0, 0, W, H);
    quad(ctx, [[0, 0, 0], [FIELD.w, 0, 0], [FIELD.w, FIELD.d, 0], [0, FIELD.d, 0]], '#3a4f8a');
    quad(ctx, [[0, FIELD.d, 0], [FIELD.w, FIELD.d, 0], [FIELD.w, FIELD.d, 34], [0, FIELD.d, 34]], 'rgba(255,255,255,.07)');
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let x = 20; x < FIELD.w; x += 20) { ctx.moveTo(px(x, 0), py(0, 0)); ctx.lineTo(px(x, FIELD.d), py(FIELD.d, 0)); }
    for (let y = 20; y < FIELD.d; y += 20) { ctx.moveTo(px(0, y), py(y, 0)); ctx.lineTo(px(FIELD.w, y), py(y, 0)); }
    ctx.stroke();
    quad(ctx, [[1, 1, 0], [CHUTE, 1, 0], [CHUTE, CHUTE, 0], [1, CHUTE, 0]], '#05060f');
    // 腕の影（真下の位置）
    disc(ctx, px(state.claw.x, state.claw.y), py(state.claw.y, 0), 6, 6 * DEPTH * 0.6, 'rgba(0,0,0,.4)');
    // 奥から順に描く。腕は、同じ奥行きの景品の手前
    const items = state.prizes.map((prize) => ({ y: prize.y, draw: () => drawPrize(ctx, prize) }));
    items.push({ y: state.claw.y - 0.1, draw: () => drawClaw(ctx, state.claw) });
    items.sort((a, b) => b.y - a.y);
    for (const item of items) item.draw();
}

// 横から見た図：左が手前、右が奥。腕の近くの列の景品だけを濃く描く
export function drawSide(ctx, state) {
    ctx.clearRect(0, 0, SIDE_W, SIDE_H);
    const k = SIDE_W / (FIELD.d + 4);
    const base = SIDE_H - 3;
    const zk = (SIDE_H - 8) / FIELD.top;
    ctx.fillStyle = '#05060f';
    ctx.fillRect(2 * k, base, CHUTE * k, 3);
    ctx.fillStyle = '#3a4f8a';
    ctx.fillRect((CHUTE + 2) * k, base, (FIELD.d - CHUTE) * k, 3);
    for (const prize of state.prizes) {
        const { r, h, color } = KINDS[prize.kind];
        ctx.globalAlpha = Math.abs(prize.x - state.claw.x) < r ? 1 : 0.25;
        ctx.fillStyle = color;
        ctx.fillRect((prize.y - r + 2) * k, base - (prize.z + h) * zk, r * 2 * k, h * zk);
    }
    ctx.globalAlpha = 1;
    const x = (state.claw.y + 2) * k;
    const y = base - state.claw.z * zk;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, y - 4);
    ctx.lineTo(x - 3, y);
    ctx.moveTo(x, y - 4);
    ctx.lineTo(x + 3, y);
    ctx.stroke();
}
