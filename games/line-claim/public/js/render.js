/**
 * 陣取りラインの絵。盤の座標は、マス1つが CELL
 * 色だけに頼らない：引いた線は明るい点線の四角、敵は丸にとげ、陸を回る敵はひし形、自分は白い枠の四角
 */

import { W, H, LAND, TRAIL } from './game.js';

export const CELL = 10;
export const WIDTH = W * CELL;
export const HEIGHT = H * CELL;
export const COLORS = { sea: '#101b33', land: '#2f8f7f', landMark: '#3fa894', trail: '#ffd166', ball: '#ff6b6b', walker: '#c58bff', player: '#ffffff' };

export function drawBall(ctx, x, y) {
    ctx.strokeStyle = COLORS.ball;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + dx * 8, y + dy * 8);
    }
    ctx.stroke();
    ctx.fillStyle = COLORS.ball;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(x - 1.5, y - 1.5, 1.6, 0, Math.PI * 2);
    ctx.fill();
}

export function drawWalker(ctx, x, y) {
    ctx.fillStyle = COLORS.walker;
    ctx.strokeStyle = '#2a0f45';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y - 7);
    ctx.lineTo(x + 7, y);
    ctx.lineTo(x, y + 7);
    ctx.lineTo(x - 7, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
}

export function drawPlayer(ctx, x, y) {
    ctx.fillStyle = '#1c2b4f';
    ctx.fillRect(x - 7, y - 7, 14, 14);
    ctx.strokeStyle = COLORS.player;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x - 6, y - 6, 12, 12);
    ctx.fillStyle = COLORS.trail;
    ctx.fillRect(x - 2, y - 2, 4, 4);
}

export function drawGrid(ctx, grid, width, height) {
    ctx.fillStyle = COLORS.sea;
    ctx.fillRect(0, 0, width * CELL, height * CELL);
    for (let i = 0; i < grid.length; i++) {
        const x = (i % width) * CELL;
        const y = Math.floor(i / width) * CELL;
        if (grid[i] === LAND) {
            ctx.fillStyle = COLORS.land;
            ctx.fillRect(x, y, CELL + 0.3, CELL + 0.3);
            if ((i % width + Math.floor(i / width)) % 4 === 0) {
                ctx.fillStyle = COLORS.landMark;
                ctx.fillRect(x + 3, y + 3, 3, 3);
            }
        } else if (grid[i] === TRAIL) {
            ctx.fillStyle = COLORS.trail;
            ctx.fillRect(x + 1.5, y + 1.5, CELL - 3, CELL - 3);
        }
    }
}

export function drawState(ctx, state, { flash = false } = {}) {
    drawGrid(ctx, state.grid, W, H);
    for (const b of state.balls) drawBall(ctx, b.x * CELL, b.y * CELL);
    for (const w of state.walkers) drawWalker(ctx, w.x * CELL, w.y * CELL);
    // ミスのあとの待ちは、自分を点滅させる（動きを減らす設定では、点滅させない）
    if (!flash || Math.floor(state.wait / 8) % 2 === 0) drawPlayer(ctx, (state.player.x + 0.5) * CELL, (state.player.y + 0.5) * CELL);
    if (state.waiting === 'clear') {
        ctx.fillStyle = 'rgba(0, 0, 0, .55)';
        ctx.fillRect(0, HEIGHT / 2 - 30, WIDTH, 60);
        ctx.fillStyle = '#fff';
        ctx.font = 'bold 26px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${state.stage}面クリア！`, WIDTH / 2, HEIGHT / 2);
    }
}
