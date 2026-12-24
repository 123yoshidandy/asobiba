/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 * 追っ手は色と形の両方で見分ける（いたち：丸い耳 / ふくろう：とがった耳と大きな目 / へび：舌 / きつね：三角の顔）
 */

import { UNIT, position } from './game.js';
import { COLS, ROWS } from './maze.js';

export const CELL = 28;
export const WIDTH = COLS * CELL;
export const HEIGHT = ROWS * CELL;
export const COLORS = { bg: '#1c2f1f', hedge: '#4f8a4d', hedgeLight: '#6fae62', gold: '#ffd166', text: '#f3f8ff', muted: '#bcd8bb' };

const dot = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};
const tri = (ctx, points, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
};

export function text(ctx, value, x, y, { size = 14, color = COLORS.text, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

export function drawAcorn(ctx, x, y) {
    dot(ctx, x, y + 1, 3.6, '#d99a52');
    ctx.fillStyle = '#8a5a2b';
    ctx.fillRect(x - 4, y - 3.5, 8, 3);
    ctx.fillRect(x - 0.8, y - 6, 1.6, 3);
}

export function drawMushroom(ctx, x, y) {
    ctx.fillStyle = '#f4ead6';
    ctx.fillRect(x - 3, y, 6, 9);
    ctx.fillStyle = '#d65a7a';
    ctx.beginPath();
    ctx.arc(x, y + 1, 10, Math.PI, 0);
    ctx.fill();
    dot(ctx, x - 4, y - 3, 2, '#fff');
    dot(ctx, x + 3, y - 5, 1.6, '#fff');
}

export function drawSquirrel(ctx, x, y, face = 1) {
    const flip = face === 3 ? -1 : 1;
    dot(ctx, x - 9 * flip, y - 3, 7, '#e8a35c');       // しっぽ
    dot(ctx, x - 9 * flip, y - 5, 3.5, '#f6cf98');
    dot(ctx, x + flip, y + 2, 9, '#c9763a');
    tri(ctx, [[x + flip - 6, y - 4], [x + flip - 4, y - 13], [x + flip, y - 6]], '#c9763a');
    tri(ctx, [[x + flip + 1, y - 6], [x + flip + 5, y - 13], [x + flip + 7, y - 4]], '#c9763a');
    dot(ctx, x + 4 * flip, y, 2, '#21130a');
    dot(ctx, x + 3 * flip, y + 6, 3, '#f6dcb4');
}

const CHASER_COLORS = ['#e8605a', '#a98be8', '#5ec9c0', '#f0b43c'];
export const CHASER_NAMES = ['いたち', 'ふくろう', 'へび', 'きつね'];

export function drawChaser(ctx, kind, x, y, { asleep = false, waiting = false } = {}) {
    ctx.save();
    if (waiting) ctx.globalAlpha = 0.4;
    const color = asleep ? '#8c9a93' : CHASER_COLORS[kind];
    if (kind === 0) {
        dot(ctx, x - 7, y - 7, 4, color);
        dot(ctx, x + 7, y - 7, 4, color);
        dot(ctx, x, y + 1, 10, color);
    } else if (kind === 1) {
        tri(ctx, [[x - 11, y - 11], [x - 2, y - 7], [x - 10, y]], color);
        tri(ctx, [[x + 11, y - 11], [x + 2, y - 7], [x + 10, y]], color);
        dot(ctx, x, y + 1, 10, color);
    } else if (kind === 2) {
        dot(ctx, x, y + 4, 9, color);
        dot(ctx, x, y - 4, 7.5, color);
        tri(ctx, [[x - 2, y + 2], [x + 2, y + 2], [x, y + 11]], '#d22b4a');
    } else tri(ctx, [[x - 12, y - 11], [x, y - 4], [x + 12, y - 11], [x + 9, y + 3], [x, y + 12], [x - 9, y + 3]], color);
    if (asleep) {
        ctx.fillStyle = '#1b2420';
        ctx.fillRect(x - 7, y - 2, 5, 1.8);
        ctx.fillRect(x + 2, y - 2, 5, 1.8);
        text(ctx, 'z', x + 9, y - 9, { size: 10 });
    } else {
        for (const s of [-1, 1]) {
            dot(ctx, x + s * 4, y - 2, kind === 1 ? 4 : 3, '#fff');
            dot(ctx, x + s * 4, y - 1.5, 1.8, '#1b1020');
        }
    }
    ctx.restore();
}

export function drawMaze(ctx, grid) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            if (grid[y][x] !== '#') continue;
            ctx.fillStyle = COLORS.hedge;
            ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
            dot(ctx, x * CELL + 8, y * CELL + 8, 4, COLORS.hedgeLight);
            dot(ctx, x * CELL + 20, y * CELL + 19, 5, COLORS.hedgeLight);
        }
    }
}

export function drawField(ctx, state, { banner = '' } = {}) {
    drawMaze(ctx, state.grid);
    state.food.forEach((item, i) => {
        if (!item) return;
        const x = (i % COLS) * CELL + CELL / 2;
        const y = Math.floor(i / COLS) * CELL + CELL / 2;
        if (item === 1) drawAcorn(ctx, x, y);
        else drawMushroom(ctx, x, y);
    });
    const center = (e) => {
        const p = position(e);
        return [p.x / UNIT * CELL + CELL / 2, p.y / UNIT * CELL + CELL / 2];
    };
    drawSquirrel(ctx, ...center(state.player), state.player.face);
    for (const c of state.chasers) {
        // ねむりが切れる前は、点滅の代わりに色を戻して知らせる
        drawChaser(ctx, c.kind, ...center(c), { asleep: c.sleep > 90, waiting: c.wait > 0 });
    }
    if (banner) {
        ctx.fillStyle = 'rgba(8, 20, 12, .7)';
        ctx.fillRect(40, HEIGHT / 2 - 28, WIDTH - 80, 56);
        text(ctx, banner, WIDTH / 2, HEIGHT / 2, { size: 24, color: COLORS.gold });
    }
}
