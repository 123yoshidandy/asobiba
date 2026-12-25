/**
 * 盤の座標（横 360 × 縦 300）で、砂浜とコートを描く（画面と遊び方の図で同じもの）
 */

import { WIDTH, HEIGHT, GROUND, NET, NET_TOP, LINE_LEFT, LINE_RIGHT, BALL_R, BODY } from './game.js';

export const W = WIDTH;
export const H = HEIGHT;
export const SEAT_COLORS = ['#ff6f61', '#2f9df4'];

const circle = (ctx, x, y, r, color) => {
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

function beach(ctx) {
    const sky = ctx.createLinearGradient(0, 0, 0, 200);
    sky.addColorStop(0, '#58b8f0');
    sky.addColorStop(1, '#cdefff');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    circle(ctx, 306, 46, 22, '#ffe680');
    for (const [x, y] of [[66, 56], [84, 52], [100, 58], [226, 92], [242, 88]]) circle(ctx, x, y, 12, 'rgba(255,255,255,.85)');
    ctx.fillStyle = '#1b87b5';
    ctx.fillRect(0, 196, W, 44);
    for (let i = 0; i < 12; i++) line(ctx, i * 32 + 6, 208 + (i % 3) * 9, i * 32 + 20, 208 + (i % 3) * 9, 'rgba(255,255,255,.5)', 2);
    ctx.fillStyle = '#f0d396';
    ctx.fillRect(0, 236, W, H - 236);
    for (let i = 0; i < 60; i++) circle(ctx, (i * 67) % W, 244 + (i * 31) % 54, 1.2, '#d9b774');
}

function court(ctx) {
    line(ctx, LINE_LEFT, GROUND + 1, LINE_RIGHT, GROUND + 1, '#1d5f86', 3);
    for (const x of [LINE_LEFT, LINE_RIGHT]) line(ctx, x, GROUND - 6, x, GROUND + 8, '#1d5f86', 4);
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillRect(NET - 2, NET_TOP, 4, GROUND - NET_TOP);
    for (let y = NET_TOP + 10; y < GROUND - 24; y += 10) line(ctx, NET - 5, y, NET + 5, y, '#44566b', 1);
    line(ctx, NET, NET_TOP, NET, GROUND + 6, '#44566b', 3);
    line(ctx, NET - 6, NET_TOP, NET + 6, NET_TOP, '#fff', 5);
}

// 選手。(x, h) は足元。肩から上の丸が、ボールを打つ所
export function drawPlayer(ctx, seat, p) {
    const dir = seat === 0 ? 1 : -1;
    const color = SEAT_COLORS[seat];
    const foot = GROUND - p.h;
    ctx.fillStyle = 'rgba(0,0,0,.18)';
    ctx.beginPath();
    ctx.ellipse(p.x, GROUND + 2, 18 - Math.min(10, p.h / 9), 4, 0, 0, Math.PI * 2);
    ctx.fill();
    const air = p.h > 0;
    line(ctx, p.x - 3, foot - 18, p.x - (air ? 12 : 8), foot - (air ? 6 : 0), '#c98a5e', 6);
    line(ctx, p.x + 3, foot - 18, p.x + (air ? 8 : 8), foot - (air ? 8 : 0), '#c98a5e', 6);
    line(ctx, p.x, foot - 34, p.x, foot - 19, color, 15);
    const head = foot - BODY;
    circle(ctx, p.x, head, 11, '#e8ac7e');
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, head - 2, 11.5, Math.PI, 0);
    ctx.fill();
    line(ctx, p.x, head - 3, p.x + dir * 15, head - 3, color, 3);
    circle(ctx, p.x + dir * 5, head + 1, 1.8, '#26303a');
    // 腕：振っている間は、前へ大きく出す
    if (p.swing > 0) {
        const t = p.swing / 16;
        line(ctx, p.x, foot - 32, p.x + dir * (26 - t * 12), foot - 52 - t * 22, '#c98a5e', 6);
        ctx.strokeStyle = 'rgba(255,255,255,.8)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(p.x, head, 30, dir > 0 ? -1.9 : -Math.PI + 0.3, dir > 0 ? -0.3 : -1.25);
        ctx.stroke();
    } else line(ctx, p.x, foot - 32, p.x + dir * 14, foot - (air ? 50 : 26), '#c98a5e', 6);
}

export function drawBall(ctx, ball) {
    ctx.fillStyle = 'rgba(0,0,0,.2)';
    ctx.beginPath();
    ctx.ellipse(ball.x, GROUND + 2, 9, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // 画面より上にあるときは、上の端に印を出す
    if (ball.y < -BALL_R) {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.moveTo(ball.x, 4);
        ctx.lineTo(ball.x - 9, 18);
        ctx.lineTo(ball.x + 9, 18);
        ctx.fill();
        return;
    }
    circle(ctx, ball.x, ball.y, BALL_R + 1.5, '#8a6a12');
    circle(ctx, ball.x, ball.y, BALL_R, '#fff6c2');
    const a = ball.x / 14;
    const dx = Math.cos(a) * BALL_R;
    const dy = Math.sin(a) * BALL_R;
    line(ctx, ball.x - dx, ball.y - dy, ball.x + dx, ball.y + dy, '#e2a51c', 2);
    line(ctx, ball.x, ball.y, ball.x + dy * 0.9, ball.y - dx * 0.9, '#2f8fd0', 2);
}

export function drawCourt(ctx, state) {
    beach(ctx);
    court(ctx);
    state.players.forEach((p, seat) => drawPlayer(ctx, seat, p));
    drawBall(ctx, state.ball);
    // 続けて触れた数
    const { side, n } = state.touches;
    if (side !== null && state.sub === 'rally') {
        const x = side === 0 ? 90 : 270;
        for (let i = 0; i < 3; i++) circle(ctx, x - 16 + i * 16, 288, 5, i < n ? SEAT_COLORS[side] : 'rgba(0,0,0,.18)');
    }
}
