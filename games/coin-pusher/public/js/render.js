/**
 * 押し出し台を canvas に描く
 */

import { W, H, R, FRONT, DROP_Y, FALL, RULES, faceAt } from './game.js';

const dot = (ctx, x, y, rx, ry, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
};

const GLASS = ['#6fd0e8', '#f58fb0', '#9fe08a', '#b9a0ff'];

export function drawItem(ctx, kind, x, y, id = 0, r = R) {
    dot(ctx, x + 0.8, y + 1, r, r, 'rgba(0, 0, 0, .3)');
    if (kind === 'glass') {
        dot(ctx, x, y, r, r, GLASS[id % GLASS.length]);
        dot(ctx, x - r * 0.35, y - r * 0.35, r * 0.28, r * 0.28, 'rgba(255, 255, 255, .85)');
        return;
    }
    if (kind === 'acorn') {
        dot(ctx, x, y + r * 0.1, r * 0.82, r * 0.95, '#d19246');
        dot(ctx, x, y - r * 0.45, r * 0.95, r * 0.55, '#70461f');
        dot(ctx, x, y - r * 0.95, r * 0.14, r * 0.25, '#70461f');
        return;
    }
    if (kind === 'walnut') {
        dot(ctx, x, y, r, r * 0.95, '#c3a06c');
        ctx.strokeStyle = '#6e5028';
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.lineTo(x, y + r);
        ctx.moveTo(x - r * 0.6, y - r * 0.4);
        ctx.lineTo(x - r * 0.25, y + r * 0.4);
        ctx.moveTo(x + r * 0.6, y - r * 0.4);
        ctx.lineTo(x + r * 0.25, y + r * 0.4);
        ctx.stroke();
        return;
    }
    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.1);
    ctx.bezierCurveTo(x + r * 1.5, y - r * 0.1, x + r, y + r, x, y + r);
    ctx.bezierCurveTo(x - r, y + r, x - r * 1.5, y - r * 0.1, x, y - r * 1.1);
    ctx.fill();
    dot(ctx, x, y + r * 0.6, r * 0.7, r * 0.3, '#fff0b0');
}

export function draw(ctx, state) {
    const rules = RULES[state.level];
    const face = faceAt(state.tick);
    ctx.fillStyle = '#2c7a5e';
    ctx.fillRect(0, 0, W, H);
    // こぼれ口
    ctx.fillStyle = '#06120e';
    ctx.fillRect(0, rules.gutterY, rules.gutter - R / 2, FRONT - rules.gutterY + R);
    ctx.fillRect(W - rules.gutter + R / 2, rules.gutterY, rules.gutter - R / 2, FRONT - rules.gutterY + R);
    // 受け皿
    ctx.fillStyle = '#8a5a32';
    ctx.fillRect(0, FRONT + R, W, H - FRONT - R);
    ctx.fillStyle = '#ffd27a';
    ctx.fillRect(rules.gutter, FRONT + R, W - rules.gutter * 2, 1.2);
    ctx.fillStyle = '#fff2d0';
    ctx.font = 'bold 4.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('受け皿', W / 2, H - 2);
    // 板
    ctx.fillStyle = '#a06d40';
    ctx.fillRect(0, 0, W, face);
    ctx.fillStyle = '#c99a63';
    ctx.fillRect(0, face - 3, W, 3);
    for (const item of state.items) drawItem(ctx, item.kind, item.x, item.y, item.id);
    for (const f of state.falling) {
        const t = f.left / FALL;
        const y = Math.max(DROP_Y, face + R);
        dot(ctx, f.x, y, R * (1 - t * 0.5), R * (1 - t * 0.5), 'rgba(0, 0, 0, .3)');
        drawItem(ctx, f.kind, f.x, y - t * 14, f.id);
    }
}
