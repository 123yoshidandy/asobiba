/**
 * 盤の描画（canvas）。絵はすべて図形で描く。人は色のほかに番号でも見分けられる
 */

import { COLS, ROWS, CELLS, SOLID, SOFT, FUSE, FLAME, SHRINK_AT, xOf, yOf, moveTicks, nextShrink, blastCells } from './game.js';

export const CELL = 40;
export const W = COLS * CELL;
export const H = ROWS * CELL;
export const PLAYER_COLORS = ['#ff6b7a', '#5cb8ff', '#6fdc8c', '#ffd24a'];

function box(ctx, cell, color, pad = 0) {
    ctx.fillStyle = color;
    ctx.fillRect(xOf(cell) * CELL + pad, yOf(cell) * CELL + pad, CELL - pad * 2, CELL - pad * 2);
}

function circle(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

const center = (cell) => [xOf(cell) * CELL + CELL / 2, yOf(cell) * CELL + CELL / 2];

function item(ctx, cell, type) {
    const [x, y] = center(cell);
    box(ctx, cell, '#f6f8fb', 6);
    if (type === 'bomb') {
        circle(ctx, x - 1, y + 2, 9, '#23233a');
        ctx.fillStyle = '#23233a';
        ctx.fillRect(x + 4, y - 11, 4, 8);
    } else if (type === 'fire') {
        ctx.fillStyle = '#e8572a';
        ctx.beginPath();
        ctx.moveTo(x, y - 12);
        ctx.quadraticCurveTo(x + 14, y + 4, x, y + 11);
        ctx.quadraticCurveTo(x - 14, y + 4, x, y - 12);
        ctx.fill();
        circle(ctx, x, y + 4, 4, '#ffd24a');
    } else {
        ctx.strokeStyle = '#2a7bd6';
        ctx.lineWidth = 4;
        ctx.beginPath();
        for (const dx of [-7, 3]) {
            ctx.moveTo(x + dx, y - 8);
            ctx.lineTo(x + dx + 8, y);
            ctx.lineTo(x + dx, y + 8);
        }
        ctx.stroke();
    }
}

export function playerPoint(p) {
    const [x, y] = center(p.cell);
    if (p.to === null) return [x, y];
    const [tx, ty] = center(p.to);
    const k = p.t / moveTicks(p);
    return [x + (tx - x) * k, y + (ty - y) * k];
}

function player(ctx, p, seat, you) {
    const [x, y] = playerPoint(p);
    if (seat === you) {
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 18, 0, Math.PI * 2);
        ctx.stroke();
    }
    circle(ctx, x, y, 14, PLAYER_COLORS[seat]);
    ctx.fillStyle = '#10142b';
    ctx.font = 'bold 17px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(seat + 1), x, y + 1);
}

export function drawBoard(ctx, state, { marks = true, motion = true, you = 0 } = {}) {
    ctx.fillStyle = '#1d2a3f';
    ctx.fillRect(0, 0, W, H);
    for (let c = 0; c < CELLS; c++) {
        if ((xOf(c) + yOf(c)) % 2) box(ctx, c, '#22314a');
        if (state.grid[c] === SOLID) {
            box(ctx, c, '#8b96ad', 1);
            box(ctx, c, '#a9b4c9', 5);
        } else if (state.grid[c] === SOFT) {
            box(ctx, c, '#a8682f', 2);
            ctx.strokeStyle = '#6f3f17';
            ctx.lineWidth = 3;
            const x = xOf(c) * CELL, y = yOf(c) * CELL;
            ctx.beginPath();
            ctx.moveTo(x + 6, y + 6);
            ctx.lineTo(x + CELL - 6, y + CELL - 6);
            ctx.moveTo(x + 4, y + CELL / 2);
            ctx.lineTo(x + CELL / 2, y + CELL - 4);
            ctx.stroke();
        }
    }
    for (const [c, type] of Object.entries(state.items)) item(ctx, Number(c), type);

    // 爆風の届くマス（小さな斜め十字の印）
    if (marks) {
        ctx.strokeStyle = 'rgba(255, 150, 120, .85)';
        ctx.lineWidth = 3;
        for (const c of new Set(state.bombs.flatMap(b => blastCells(state, b)))) {
            const [x, y] = center(c);
            ctx.beginPath();
            ctx.moveTo(x - 6, y - 6);
            ctx.lineTo(x + 6, y + 6);
            ctx.moveTo(x + 6, y - 6);
            ctx.lineTo(x - 6, y + 6);
            ctx.stroke();
        }
    }
    // 次に壁になるマスは、黄色い枠で知らせる
    if (state.frame > SHRINK_AT - 180) {
        ctx.strokeStyle = '#ffd24a';
        ctx.lineWidth = 3;
        for (let i = 0; i < 4; i++) {
            const next = nextShrink(state, i);
            if (next) ctx.strokeRect(xOf(next.cell) * CELL + 3, yOf(next.cell) * CELL + 3, CELL - 6, CELL - 6);
        }
    }
    for (const b of state.bombs) {
        const [x, y] = center(b.cell);
        const beat = motion && Math.floor(b.fuse / (b.fuse < FUSE / 3 ? 6 : 14)) % 2 ? 2 : 0;
        circle(ctx, x, y + 2, 13 + beat, '#10101c');
        circle(ctx, x - 4, y - 3, 4, '#5a5a78');
        circle(ctx, x + 8, y - 13, b.fuse < FUSE / 3 ? 5 : 3, '#ffd24a');
    }
    for (const f of state.flames) {
        const shrinkBy = motion ? Math.floor((FLAME - f.t) / 6) : 0;
        box(ctx, f.cell, '#ff7a2f', 1 + shrinkBy);
        box(ctx, f.cell, '#ffe27a', 10 + shrinkBy);
    }
    state.players.forEach((p, seat) => { if (p.alive) player(ctx, p, seat, you); });
}
