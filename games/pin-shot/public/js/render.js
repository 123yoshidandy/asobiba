/**
 * ピン落としの絵。盤の座標は game.js と同じ
 * 色だけに頼らない：的のピンは橙で、内側に星の印がある。ふつうのピンは青い丸
 */

import { W, H, PEG, BALL, LAUNCH, launchVelocity } from './game.js';

export const COLORS = { sky: '#141a3a', peg: '#6fb7ff', target: '#ff9f2e', ball: '#f4f6ff', guide: '#ffffff' };

const circle = (ctx, x, y, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};

export function drawPeg(ctx, x, y, target, r = PEG) {
    circle(ctx, x, y, r, target ? COLORS.target : COLORS.peg);
    if (!target) {
        circle(ctx, x - r * 0.3, y - r * 0.3, r * 0.28, 'rgba(255, 255, 255, .7)');
        return;
    }
    ctx.fillStyle = '#3a1c00';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const d = i % 2 ? r * 0.32 : r * 0.72;
        ctx.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
    }
    ctx.closePath();
    ctx.fill();
}

export const drawBall = (ctx, x, y) => circle(ctx, x, y, BALL, COLORS.ball);

function drawLauncher(ctx, aim) {
    const { vx, vy } = launchVelocity(aim);
    const length = Math.sqrt(vx * vx + vy * vy);
    ctx.strokeStyle = '#8d96c8';
    ctx.lineWidth = 12;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(LAUNCH.x, LAUNCH.y);
    ctx.lineTo(LAUNCH.x + vx / length * 20, LAUNCH.y + vy / length * 20);
    ctx.stroke();
    circle(ctx, LAUNCH.x, LAUNCH.y, 12, '#59619a');
}

export function drawField(ctx, state, { aim = state.aim, guide = [], effects = [], reduce = false } = {}) {
    ctx.fillStyle = COLORS.sky;
    ctx.fillRect(0, 0, W, H);
    drawLauncher(ctx, aim);
    for (const p of guide) circle(ctx, p.x, p.y, 2.4, COLORS.guide);
    for (const p of state.pegs) drawPeg(ctx, p.x, p.y, p.target);
    // 消えたピンの輪（動きを減らす設定では、広げない）
    for (const e of effects) {
        ctx.strokeStyle = e.target ? COLORS.target : COLORS.peg;
        ctx.globalAlpha = 1 - e.age / 20;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, PEG + (reduce ? 0 : e.age), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
    if (state.ball) drawBall(ctx, state.ball.x, state.ball.y);
}
