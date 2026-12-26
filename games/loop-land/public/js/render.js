/**
 * 盤の描画（canvas）。絵はすべて図形で描く。見えているマスだけを描く
 * 自分の陣地は白い点と白い縁、自分の線は白い芯で、色のほかでも見分けられる。CPU は番号を付ける
 */

import { SIZE, CELLS, DIRS, cellOf, xOf, yOf, MOVE_TICKS } from './game.js';

export const PLAYER_COLORS = ['#35c9ff', '#ff5f7a', '#ffd23f', '#54d98c', '#b98cff', '#ff9a3c'];
const LAND = ['#1d7fae', '#a83a52', '#a88a25', '#2f8a58', '#7457a8', '#a8632a'];
const LINE = ['#8fe2ff', '#ffa9b7', '#ffe794', '#a5ecc4', '#d6bfff', '#ffc791'];
const FLOOR = '#222c42';
const GRID = '#27324b';
const OUT = '#0a0e18';
const REVEAL_STEP = 0.012;             // 塗り広がり：1マス離れるごとに遅れる秒
const REVEAL_FADE = 0.45;
export const EFFECT_SECONDS = 1.4;

const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const MINI_LAND = [rgb(FLOOR), ...PLAYER_COLORS.map(rgb)];
const MINI_LINE = LINE.map(rgb);

// 頭の、今の描く位置（前のマスから次のマスへ、alpha だけ進んだ所）
export const headX = (p, alpha) => p.px + (p.x - p.px) * alpha;
export const headY = (p, alpha) => p.py + (p.y - p.py) * alpha;

export const alphaOf = (state, extra = 0) => Math.min(1, ((state.frame % MOVE_TICKS) + extra) / MOVE_TICKS);

/**
 * view：{ width, height（画面の大きさ）, cell（1マスの大きさ）, x, y（真ん中に置くマス。小数可） }
 */
export function drawBoard(ctx, state, view, { you = 0, alpha = 1, effects = [], now = 0, motion = true, labels = true } = {}) {
    const { width, height, cell } = view;
    const ox = width / 2 - (view.x + 0.5) * cell;
    const oy = height / 2 - (view.y + 0.5) * cell;
    const x0 = Math.max(0, Math.floor(-ox / cell));
    const y0 = Math.max(0, Math.floor(-oy / cell));
    const x1 = Math.min(SIZE - 1, Math.floor((width - ox) / cell));
    const y1 = Math.min(SIZE - 1, Math.floor((height - oy) / cell));
    const { owner, trail } = state;
    const mine = you + 1;

    ctx.fillStyle = OUT;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = FLOOR;
    ctx.fillRect(ox, oy, SIZE * cell, SIZE * cell);
    ctx.fillStyle = GRID;
    for (let x = x0; x <= x1; x++) ctx.fillRect(ox + x * cell, oy + y0 * cell, 1, (y1 - y0 + 1) * cell);
    for (let y = y0; y <= y1; y++) ctx.fillRect(ox + x0 * cell, oy + y * cell, (x1 - x0 + 1) * cell, 1);

    // 陣地（同じ持ち主が横に続く分は、まとめて塗る）
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const id = owner[cellOf(x, y)];
            if (!id) continue;
            let end = x;
            while (end < x1 && owner[cellOf(end + 1, y)] === id) end++;
            ctx.fillStyle = LAND[id - 1];
            ctx.fillRect(ox + x * cell, oy + y * cell, (end - x + 1) * cell + 0.5, cell + 0.5);
            x = end;
        }
    }
    // 自分の陣地：点と、外との境の太い縁
    const dot = Math.max(2, cell * 0.14);
    const edge = Math.max(2, cell * 0.16);
    ctx.fillStyle = 'rgba(255, 255, 255, .42)';
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            if (owner[cellOf(x, y)] === mine) ctx.fillRect(ox + (x + 0.5) * cell - dot / 2, oy + (y + 0.5) * cell - dot / 2, dot, dot);
        }
    }
    ctx.fillStyle = '#ffffff';
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const c = cellOf(x, y);
            if (owner[c] !== mine) continue;
            const left = ox + x * cell;
            const top = oy + y * cell;
            if (x === 0 || owner[c - 1] !== mine) ctx.fillRect(left, top, edge, cell);
            if (x === SIZE - 1 || owner[c + 1] !== mine) ctx.fillRect(left + cell - edge, top, edge, cell);
            if (y === 0 || owner[c - SIZE] !== mine) ctx.fillRect(left, top, cell, edge);
            if (y === SIZE - 1 || owner[c + SIZE] !== mine) ctx.fillRect(left, top + cell - edge, cell, edge);
        }
    }
    // 線
    const pad = cell * 0.08;
    const core = cell * 0.36;
    for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
            const id = trail[cellOf(x, y)];
            if (!id) continue;
            ctx.fillStyle = LINE[id - 1];
            ctx.fillRect(ox + x * cell + pad, oy + y * cell + pad, cell - pad * 2, cell - pad * 2);
            if (id === mine) {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(ox + (x + 0.5) * cell - core / 2, oy + (y + 0.5) * cell - core / 2, core, core);
            }
        }
    }
    // 囲んだ所が塗り広がる
    if (motion) {
        for (const effect of effects) {
            const t = (now - effect.start) / 1000;
            ctx.fillStyle = '#ffffff';
            for (const c of effect.cells) {
                const x = xOf(c);
                const y = yOf(c);
                if (x < x0 || x > x1 || y < y0 || y > y1) continue;
                const local = t - (Math.abs(x - effect.x) + Math.abs(y - effect.y)) * REVEAL_STEP;
                if (local < 0 || local > REVEAL_FADE) continue;
                ctx.globalAlpha = 0.75 * (1 - local / REVEAL_FADE);
                ctx.fillRect(ox + x * cell, oy + y * cell, cell, cell);
            }
            ctx.globalAlpha = 1;
        }
    }
    // 盤の端
    ctx.strokeStyle = '#7d8cb5';
    ctx.lineWidth = 3;
    ctx.strokeRect(ox - 1.5, oy - 1.5, SIZE * cell + 3, SIZE * cell + 3);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of state.players) {
        if (!p.alive) continue;
        const x = ox + (headX(p, alpha) + 0.5) * cell;
        const y = oy + (headY(p, alpha) + 0.5) * cell;
        if (x < -cell * 2 || x > width + cell * 2 || y < -cell * 2 || y > height + cell * 2) continue;
        drawHead(ctx, p, x, y, cell, p.seat === you);
        if (p.seat === you && labels) outlined(ctx, 'あなた', x, y - cell * 1.35, Math.max(11, cell * 0.6));
    }
    // 増えた広さ
    for (const effect of effects) {
        if (!effect.text) continue;
        const t = (now - effect.start) / 1000;
        const p = state.players[you];
        const x = ox + (headX(p, alpha) + 0.5) * cell;
        const y = oy + (headY(p, alpha) + 0.5) * cell - cell * 2.4 - (motion ? Math.min(1, t) * cell : 0);
        outlined(ctx, effect.text, x, y, Math.max(16, cell * 1.1));
    }
}

function outlined(ctx, text, x, y, size) {
    ctx.font = `800 ${Math.round(size)}px sans-serif`;
    ctx.lineWidth = Math.max(3, size * 0.22);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0a0e18';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(text, x, y);
}

function drawHead(ctx, p, x, y, cell, isYou) {
    const size = cell * 1.3;
    const r = size * 0.28;
    const left = x - size / 2;
    const top = y - size / 2;
    ctx.beginPath();
    ctx.moveTo(left + r, top);
    ctx.arcTo(left + size, top, left + size, top + size, r);
    ctx.arcTo(left + size, top + size, left, top + size, r);
    ctx.arcTo(left, top + size, left, top, r);
    ctx.arcTo(left, top, left + size, top, r);
    ctx.closePath();
    ctx.fillStyle = PLAYER_COLORS[p.seat];
    ctx.fill();
    ctx.lineWidth = Math.max(2, cell * 0.14);
    ctx.strokeStyle = isYou ? '#ffffff' : '#0a0e18';
    ctx.stroke();
    if (isYou) {
        // 向きの三角
        const [dx, dy] = DIRS[p.dir];
        const s = size * 0.3;
        ctx.beginPath();
        ctx.moveTo(x + dx * s, y + dy * s);
        ctx.lineTo(x - dx * s * 0.6 - dy * s * 0.8, y - dy * s * 0.6 + dx * s * 0.8);
        ctx.lineTo(x - dx * s * 0.6 + dy * s * 0.8, y - dy * s * 0.6 - dx * s * 0.8);
        ctx.closePath();
        ctx.fillStyle = '#0a0e18';
        ctx.fill();
    } else {
        ctx.fillStyle = '#0a0e18';
        ctx.font = `800 ${Math.round(size * 0.66)}px sans-serif`;
        ctx.fillText(String(p.seat), x, y + size * 0.04);
    }
}

// 全体図（1マス＝1画素）。image は SIZE×SIZE の ImageData を使い回す
export function drawMini(ctx, image, state, you = 0) {
    const data = image.data;
    for (let c = 0; c < CELLS; c++) {
        const color = state.trail[c] ? MINI_LINE[state.trail[c] - 1] : MINI_LAND[state.owner[c]];
        const i = c * 4;
        data[i] = color[0];
        data[i + 1] = color[1];
        data[i + 2] = color[2];
        data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    for (const p of state.players) {
        if (!p.alive) continue;
        const size = p.seat === you ? 7 : 3;
        ctx.fillStyle = p.seat === you ? '#ffffff' : '#0a0e18';
        ctx.fillRect(p.x - (size - 1) / 2, p.y - (size - 1) / 2, size, size);
        if (p.seat === you) {
            ctx.fillStyle = '#0a0e18';
            ctx.fillRect(p.x - 1, p.y - 1, 3, 3);
        }
    }
}
