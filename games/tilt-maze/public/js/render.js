/**
 * 玉ころがしの絵。盤の座標は、マス1つが 1
 * 色だけに頼らない：穴は黒い丸に白い縁、ゴールは旗と「ゴール」、途中の旗は三角の旗
 */

import { BALL, WIDTH, HEIGHT, FALL_FRAMES } from './game.js';

const circle = (ctx, x, y, r, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};

function flag(ctx, x, y, color) {
    ctx.strokeStyle = '#2b1c12';
    ctx.lineWidth = 0.08;
    ctx.beginPath();
    ctx.moveTo(x - 0.18, y + 0.35);
    ctx.lineTo(x - 0.18, y - 0.35);
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 0.15, y - 0.35);
    ctx.lineTo(x + 0.3, y - 0.18);
    ctx.lineTo(x - 0.15, y);
    ctx.fill();
}

export function drawBoard(ctx, board) {
    ctx.fillStyle = '#e8c88f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    board.forEach((row, y) => [...row].forEach((tile, x) => {
        if (tile === '#') {
            ctx.fillStyle = '#7a5230';
            ctx.fillRect(x, y, 1, 1);
            ctx.fillStyle = 'rgba(255, 255, 255, .18)';
            ctx.fillRect(x, y, 1, 0.14);
        } else if (tile === 'o') {
            circle(ctx, x + 0.5, y + 0.5, 0.45, '#fff4dc');
            circle(ctx, x + 0.5, y + 0.5, 0.38, '#1c120a');
        } else if (tile === 'G') {
            circle(ctx, x + 0.5, y + 0.5, 0.46, '#2f7d4f');
            flag(ctx, x + 0.5, y + 0.45, '#fff');
        } else if (tile === 'F') {
            flag(ctx, x + 0.5, y + 0.5, '#c23b3b');
        } else if (tile === 'S') {
            ctx.strokeStyle = '#7a5230';
            ctx.lineWidth = 0.08;
            ctx.strokeRect(x + 0.12, y + 0.12, 0.76, 0.76);
        }
    }));
}

// shrink：穴に落ちるときに小さくする割合（0〜1）
export function drawBall(ctx, x, y, shrink = 1) {
    const r = BALL * shrink;
    circle(ctx, x + 0.06, y + 0.09, r, 'rgba(0, 0, 0, .3)');
    circle(ctx, x, y, r, '#8d99a6');
    circle(ctx, x - r * 0.3, y - r * 0.3, r * 0.32, '#fff');
}

export function fallShrink(state, reduce) {
    if (state.waiting !== 'fall') return 1;
    if (reduce) return 0.5;
    return Math.max(0.15, state.wait / FALL_FRAMES);
}
