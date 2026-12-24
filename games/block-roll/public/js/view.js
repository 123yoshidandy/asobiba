/**
 * 面と直方体を canvas に描く。上から少し手前に傾けて見る
 *   画面の位置 = (x + z×SKEW, y − z×RISE) × ますの大きさ
 */

import { tileAt, isBridge } from './game.js';

const SKEW = 0.16;
const RISE = 0.5;
export const BRIDGE_COLOR = { 1: '#5fd0e8', 2: '#f08ad0' };
const groupOf = (tile) => (tile === 'a' || tile === 'A' || tile === '1' ? 1 : 2);

const boxOf = (s) => ({ x0: s.x, x1: s.x + (s.o === 1 ? 2 : 1), y0: s.y, y1: s.y + (s.o === 2 ? 2 : 1), h: s.o === 0 ? 2 : 1 });

// 8つの角。dir があれば、その向きの下の辺を軸に angle だけ倒す
export function corners(state, dir = null, angle = 0, drop = 0) {
    const b = boxOf(state);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const out = [];
    for (const z of [0, b.h]) {
        for (const y of [b.y0, b.y1]) {
            for (const x of [b.x0, b.x1]) {
                let [px, py, pz] = [x, y, z];
                if (dir === 'R') [px, pz] = [b.x1 + (x - b.x1) * cos + z * sin, -(x - b.x1) * sin + z * cos];
                if (dir === 'L') [px, pz] = [b.x0 + (x - b.x0) * cos - z * sin, (x - b.x0) * sin + z * cos];
                if (dir === 'D') [py, pz] = [b.y1 + (y - b.y1) * cos + z * sin, -(y - b.y1) * sin + z * cos];
                if (dir === 'U') [py, pz] = [b.y0 + (y - b.y0) * cos - z * sin, (y - b.y0) * sin + z * cos];
                out.push([px, py, pz - drop]);
            }
        }
    }
    return out;
}

// 面の角の番号（外から見て順に回る）と色
const FACES = [
    { at: [4, 5, 7, 6], color: '#e9b45c' }, { at: [0, 2, 3, 1], color: '#7d5523' },
    { at: [2, 6, 7, 3], color: '#b9803a' }, { at: [0, 1, 5, 4], color: '#c98f45' },
    { at: [1, 3, 7, 5], color: '#96652c' }, { at: [0, 4, 6, 2], color: '#a87435' }
];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const center = (list) => list.reduce((sum, p) => [sum[0] + p[0] / list.length, sum[1] + p[1] / list.length, sum[2] + p[2] / list.length], [0, 0, 0]);

export function draw(canvas, field, board, state, anim = null) {
    const rect = field.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const spanX = board.width + 2 * SKEW + 0.3;
    const spanY = board.height + 2 * RISE + 0.3;
    const cell = Math.min(rect.width / spanX, rect.height / spanY, 64);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${Math.floor(spanX * cell)}px`;
    canvas.style.height = `${Math.floor(spanY * cell)}px`;
    canvas.width = Math.floor(spanX * cell * dpr);
    canvas.height = Math.floor(spanY * cell * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(cell * dpr, 0, 0, cell * dpr, 0.15 * cell * dpr, (2 * RISE + 0.15) * cell * dpr);

    const bridges = anim ? anim.bridges : state.bridges;
    for (let y = 0; y < board.height; y++) {
        for (let x = 0; x < board.width; x++) drawTile(ctx, tileAt(board, x, y), x, y, bridges);
    }
    if (anim?.hidden) return;
    const shown = anim ? anim.state : state;
    ctx.globalAlpha = anim?.alpha ?? 1;
    drawBox(ctx, corners(shown, anim?.dir, anim?.angle, anim?.drop));
    ctx.globalAlpha = 1;
}

function drawTile(ctx, tile, x, y, bridges) {
    if (tile === ' ') return;
    const square = (inset, fill) => {
        ctx.fillStyle = fill;
        ctx.fillRect(x + inset, y + inset, 1 - inset * 2, 1 - inset * 2);
    };
    const label = (text, color) => {
        ctx.fillStyle = color;
        ctx.font = 'bold 0.4px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, x + 0.5, y + 0.52);
    };
    if (isBridge(tile)) {
        const group = groupOf(tile);
        if (bridges & group) {
            square(0.04, BRIDGE_COLOR[group]);
            label(String(group), '#10132b');
        } else {
            ctx.strokeStyle = BRIDGE_COLOR[group];
            ctx.lineWidth = 0.05;
            ctx.setLineDash([0.15, 0.12]);
            ctx.strokeRect(x + 0.1, y + 0.1, 0.8, 0.8);
            ctx.setLineDash([]);
            label(String(group), BRIDGE_COLOR[group]);
        }
        return;
    }
    if (tile === 'G') {
        square(0.04, '#ffd166');
        square(0.14, '#05060f');
        return;
    }
    square(0.04, tile === 'x' ? '#d9774a' : '#8f9bc4');
    if (tile === 'x') {
        ctx.strokeStyle = '#5b2a14';
        ctx.lineWidth = 0.05;
        ctx.beginPath();
        ctx.moveTo(x + 0.2, y + 0.15);
        ctx.lineTo(x + 0.55, y + 0.45);
        ctx.lineTo(x + 0.4, y + 0.6);
        ctx.lineTo(x + 0.75, y + 0.85);
        ctx.moveTo(x + 0.55, y + 0.45);
        ctx.lineTo(x + 0.85, y + 0.35);
        ctx.stroke();
    }
    if ('aAbB'.includes(tile)) {
        const group = groupOf(tile);
        ctx.fillStyle = BRIDGE_COLOR[group];
        ctx.beginPath();
        // 軽いスイッチは丸、重いスイッチは四角
        if (tile === tile.toLowerCase()) ctx.arc(x + 0.5, y + 0.5, 0.32, 0, Math.PI * 2);
        else ctx.rect(x + 0.18, y + 0.18, 0.64, 0.64);
        ctx.fill();
        label(String(group), '#10132b');
    }
}

function drawBox(ctx, points) {
    const middle = center(points);
    for (const face of FACES) {
        const quad = face.at.map((i) => points[i]);
        const normal = sub(center(quad), middle);
        if (normal[0] * -SKEW + normal[1] * RISE + normal[2] <= 0.001) continue;
        ctx.beginPath();
        quad.forEach(([x, y, z], i) => {
            const px = x + z * SKEW;
            const py = y - z * RISE;
            if (i) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.fillStyle = face.color;
        ctx.fill();
        ctx.strokeStyle = '#4a3112';
        ctx.lineWidth = 0.04;
        ctx.stroke();
    }
}

