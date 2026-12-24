/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { W, H, BALL, GOAL, LINE_HALF, WALL_HALF, START_CLEAR, stageData } from './game.js';

function path(ctx, points, color, width, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [x, y] of points.slice(1)) ctx.lineTo(x, y);
    ctx.stroke();
    ctx.setLineDash([]);
}

function ring(ctx, x, y, r, color, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
}

export function drawBoard(ctx, state, { draft = null, guide = null } = {}) {
    const { ball, goal, walls } = stageData(state.level, state.stage);
    ctx.fillStyle = '#23463b';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255, 255, 255, .06)';
    for (let x = 20; x < W; x += 40) for (let y = 20; y < H; y += 40) ctx.fillRect(x, y, 2, 2);

    // 旗の輪
    ctx.fillStyle = 'rgba(255, 210, 74, .25)';
    ctx.beginPath();
    ctx.arc(goal[0], goal[1], GOAL, 0, Math.PI * 2);
    ctx.fill();
    ring(ctx, goal[0], goal[1], GOAL, '#ffd24a');
    path(ctx, [[goal[0], goal[1] + 10], [goal[0], goal[1] - 16]], '#fff', 2);
    ctx.fillStyle = '#ff6b7a';
    ctx.beginPath();
    ctx.moveTo(goal[0], goal[1] - 16);
    ctx.lineTo(goal[0] + 13, goal[1] - 11);
    ctx.lineTo(goal[0], goal[1] - 6);
    ctx.fill();

    for (const [x1, y1, x2, y2] of walls) path(ctx, [[x1, y1], [x2, y2]], '#b9835a', WALL_HALF * 2);
    if (guide) for (const s of guide) path(ctx, s, 'rgba(159, 227, 255, .8)', 3, [6, 8]);
    for (const s of state.strokes) path(ctx, s, '#f6f8fb', LINE_HALF * 2);
    if (draft && draft.points.length > 1) path(ctx, draft.points, draft.bad ? '#ff8f6a' : '#fff4c2', LINE_HALF * 2);
    if (state.phase === 'draw') ring(ctx, ball[0], ball[1], START_CLEAR, 'rgba(255, 255, 255, .4)', [3, 4]);

    const { x, y } = state.ball;
    ctx.fillStyle = '#ffcf6a';
    ctx.beginPath();
    ctx.arc(x, y, BALL, 0, Math.PI * 2);
    ctx.fill();
    // 転がりが分かるように、点を回す（位置から向きを決める）
    const a = (x + y) / BALL;
    ctx.fillStyle = '#7a5410';
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * 5, y + Math.sin(a) * 5, 2.4, 0, Math.PI * 2);
    ctx.fill();
}
