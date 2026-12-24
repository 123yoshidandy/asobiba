/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { UNIT, COLS, ROWS, PERIOD, laneType, itemX } from './game.js';

export const CELL = 40;
export const WIDTH = COLS * CELL;
export const HEIGHT = ROWS * CELL;
export const COLORS = { grass: '#5f9a4e', road: '#4a4d55', river: '#3f78ad', log: '#9b6b3f', gold: '#ffd166', text: '#f3f8ff', muted: '#e3cdb8' };
const CAR_COLORS = ['#e8605a', '#f0b43c', '#7fc8f0', '#c99be8', '#f3f0e6'];

const dot = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};
const box = (ctx, x, y, w, h, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
    else ctx.rect(x, y, w, h);
    ctx.fill();
};

export function text(ctx, value, x, y, { size = 14, color = COLORS.text, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

// (x, y) はマスの左上
export function drawHedgehog(ctx, x, y, face = 0) {
    ctx.save();
    ctx.translate(x + CELL / 2, y + CELL / 2);
    ctx.rotate(face * Math.PI / 2);
    // とげ
    ctx.fillStyle = '#6b4a30';
    ctx.beginPath();
    for (let i = 0; i <= 20; i++) {
        const a = -Math.PI * 0.2 + i * Math.PI * 1.4 / 20;
        const r = i % 2 ? 13 : 19;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r + 2;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
    }
    ctx.fill();
    ctx.strokeStyle = '#2b1a0e';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    dot(ctx, 0, -6, 9, '#f0d6b0');       // 顔
    dot(ctx, 0, -15, 3, '#241308');
    dot(ctx, -4, -8, 1.8, '#241308');
    dot(ctx, 4, -8, 1.8, '#241308');
    ctx.restore();
}

export function drawCar(ctx, x, y, len, dir, color) {
    const w = len * CELL;
    box(ctx, x + 2, y + 8, w - 4, CELL - 16, 8, color);
    box(ctx, x + (dir > 0 ? w - 20 : 9), y + 11, 11, CELL - 22, 3, '#22303f');
    for (const wx of [x + 10, x + w - 10]) {
        box(ctx, wx - 5, y + 4, 10, 5, 2, '#16181c');
        box(ctx, wx - 5, y + CELL - 9, 10, 5, 2, '#16181c');
    }
    dot(ctx, dir > 0 ? x + w - 4 : x + 4, y + 14, 2, '#fff7c2');
    dot(ctx, dir > 0 ? x + w - 4 : x + 4, y + CELL - 14, 2, '#fff7c2');
}

export function drawLog(ctx, x, y, len) {
    const w = len * CELL;
    box(ctx, x + 1, y + 6, w - 2, CELL - 12, 12, COLORS.log);
    ctx.fillStyle = '#7a4f2a';
    ctx.fillRect(x + 12, y + 14, w - 30, 2);
    ctx.fillRect(x + 18, y + 24, w - 36, 2);
    dot(ctx, x + w - 8, y + CELL / 2, 8, '#d2a671');
    dot(ctx, x + w - 8, y + CELL / 2, 4, '#a97a4a');
}

const rowY = (row) => (ROWS - 1 - row) * CELL;
const toPx = (units) => units / UNIT * CELL;

export function drawField(ctx, state, { banner = '', splash = null } = {}) {
    for (let row = 0; row < ROWS; row++) {
        const type = laneType(row);
        const y = rowY(row);
        ctx.fillStyle = COLORS[type];
        ctx.fillRect(0, y, WIDTH, CELL);
        if (type === 'grass') {
            for (let i = 0; i < 12; i++) dot(ctx, (i * 67 + row * 29) % WIDTH, y + 8 + (i * 13) % 26, 2.5, '#7cb566');
        } else if (type === 'road' && laneType(row + 1) === 'road') {
            ctx.fillStyle = 'rgba(255, 255, 255, .5)';
            for (let x = 6; x < WIDTH; x += 40) ctx.fillRect(x, y - 1, 18, 2);
        }
        const lane = state.lanes[row];
        if (!lane) continue;
        lane.items.forEach((item, i) => {
            const at = itemX(lane, item, state.frame);
            // 一巡りの切れ目をまたぐ分も描く
            for (const x of [at, at - PERIOD, at + PERIOD]) {
                if (x > COLS * UNIT || x + item.len * UNIT < 0) continue;
                if (type === 'road') drawCar(ctx, toPx(x), y, item.len, lane.dir, CAR_COLORS[(row * 2 + i) % CAR_COLORS.length]);
                else drawLog(ctx, toPx(x), y, item.len);
            }
        });
    }
    // 巣
    text(ctx, '巣', WIDTH / 2, rowY(ROWS - 1) + CELL / 2, { size: 18, color: '#fff6d8' });
    for (const x of [60, 300]) {
        dot(ctx, x, rowY(ROWS - 1) + 22, 14, '#c9a05a');
        dot(ctx, x, rowY(ROWS - 1) + 22, 8, '#7a5a2a');
    }
    const p = state.player;
    drawHedgehog(ctx, toPx(p.x), rowY(p.row) - (p.hop > 4 ? 4 : 0), p.face);
    if (splash) {
        ctx.strokeStyle = splash.cause === 'water' ? '#e8fbff' : COLORS.gold;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(toPx(splash.x) + CELL / 2, rowY(splash.row) + CELL / 2, 6 + splash.age * 0.8, 0, Math.PI * 2);
        ctx.stroke();
        text(ctx, { car: 'ぶつかった', water: 'おちた', away: '流された', time: '時間切れ' }[splash.cause], WIDTH / 2, rowY(5) + CELL / 2, { size: 20, color: COLORS.gold });
    }
    if (banner) {
        ctx.fillStyle = 'rgba(30, 18, 8, .75)';
        ctx.fillRect(60, rowY(5) - 4, WIDTH - 120, CELL + 8);
        text(ctx, banner, WIDTH / 2, rowY(5) + CELL / 2, { size: 24, color: COLORS.gold });
    }
}
