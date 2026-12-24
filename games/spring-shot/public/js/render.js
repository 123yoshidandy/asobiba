/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { W, H, CELL, GROUND, ORIGIN, BALL_R, TARGET_R } from './game.js';

export const COLORS = { sky: '#1f5c6b', skyLow: '#7fbcb4', ground: '#3c7a3f', gold: '#ffd166', text: '#f3f8ff', muted: '#b7d8dc', red: '#e8484f' };

const dot = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};
const line = (ctx, x1, y1, x2, y2, color, width) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
};

export function text(ctx, value, x, y, { size = 14, color = COLORS.text, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

export function drawBlock(ctx, block) {
    const x = block.col * CELL;
    const y = block.y;
    if (block.kind === 'target') {
        const cx = x + CELL / 2;
        const cy = y + CELL / 2;
        dot(ctx, cx, cy, TARGET_R + 1, '#7d1620');
        dot(ctx, cx, cy, TARGET_R, COLORS.red);
        dot(ctx, cx, cy, TARGET_R * 0.62, '#ffffff');
        dot(ctx, cx, cy, TARGET_R * 0.3, COLORS.red);
        return;
    }
    const fill = { wood: '#c48a52', stone: '#98a5b3', bomb: '#5b3b6e', iron: '#39424e' }[block.kind];
    ctx.fillStyle = fill;
    ctx.fillRect(x + 0.5, y + 0.5, CELL - 1, CELL - 1);
    ctx.strokeStyle = 'rgba(0, 0, 0, .45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 1, y + 1, CELL - 2, CELL - 2);
    if (block.kind === 'wood') {
        line(ctx, x + 4, y + 8, x + CELL - 4, y + 8, '#8a5a2e', 1.5);
        line(ctx, x + 4, y + 16, x + CELL - 4, y + 16, '#8a5a2e', 1.5);
    } else if (block.kind === 'stone') {
        line(ctx, x + 2, y + 12, x + CELL - 2, y + 12, '#6b7785', 1.5);
        line(ctx, x + 12, y + 2, x + 12, y + 12, '#6b7785', 1.5);
        if (block.hp === 1) {       // ひび
            line(ctx, x + 5, y + 4, x + 13, y + 13, '#222a33', 2);
            line(ctx, x + 13, y + 13, x + 10, y + 21, '#222a33', 2);
        }
    } else if (block.kind === 'bomb') {
        dot(ctx, x + 12, y + 13, 7, COLORS.gold);
        text(ctx, '!', x + 12, y + 13.5, { size: 12, color: '#3a2200' });
    } else {
        for (const [dx, dy] of [[5, 5], [19, 5], [5, 19], [19, 19]]) dot(ctx, x + dx, y + dy, 2, '#aab6c4');
    }
}

export function drawBall(ctx, x, y) {
    dot(ctx, x, y, BALL_R, '#f4b740');
    dot(ctx, x - 3, y - 3, 3, '#fff0c2');
}

function launcher(ctx, pullX, pullY, loaded) {
    const { x, y } = ORIGIN;
    ctx.fillStyle = '#8a5a2e';
    ctx.fillRect(x - 4, y + 18, 8, GROUND - y - 18);
    line(ctx, x, y + 22, x - 13, y - 6, '#a8713d', 7);
    line(ctx, x, y + 22, x + 13, y - 6, '#a8713d', 7);
    const bx = x + pullX * 0.45;
    const by = y + pullY * 0.45;
    if (!loaded) return line(ctx, x - 13, y - 6, x + 13, y - 6, '#f3e2c0', 2);
    line(ctx, x - 13, y - 6, bx, by, '#f3e2c0', 3);
    line(ctx, x + 13, y - 6, bx, by, '#f3e2c0', 3);
    drawBall(ctx, bx, by);
}

export function drawField(ctx, state, { pull = null, guide = [], effects = [], sub = '' } = {}) {
    ctx.fillStyle = COLORS.sky;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(127, 188, 180, .25)';
    ctx.fillRect(0, H * 0.55, W, H * 0.45);
    ctx.fillStyle = COLORS.ground;
    ctx.fillRect(0, GROUND, W, H - GROUND);
    for (const b of state.blocks) drawBlock(ctx, b);
    launcher(ctx, pull?.dx ?? 0, pull?.dy ?? 0, !state.ball && state.balls > 0);
    for (const p of guide) dot(ctx, p.x, p.y, 3, 'rgba(255, 255, 255, .8)');
    if (state.ball) drawBall(ctx, state.ball.x, state.ball.y);
    for (const e of effects) {
        ctx.strokeStyle = `rgba(255, 209, 102, ${1 - e.age / 20})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 4 + e.age * e.size, 0, Math.PI * 2);
        ctx.stroke();
    }
    // 残りの玉
    for (let i = 0; i < state.balls; i++) dot(ctx, 14 + i * 16, GROUND + 14, 6, '#f4b740');
    if (sub) text(ctx, sub, W / 2, 30, { size: 15 });
}
