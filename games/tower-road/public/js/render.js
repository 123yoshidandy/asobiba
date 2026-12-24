/**
 * 盤の描画（Canvas）。1 マスを CELL の大きさにして描く。絵はすべて図形で描く
 */

import { COLS, ROWS, pathOf, mapById, pointAt } from './maps.js';
import { towerStats } from './game.js';

export const CELL = 40;
export const WIDTH = COLS * CELL;
export const HEIGHT = ROWS * CELL;

export const COLORS = {
    grass: '#2f6b47', grass2: '#2a6141', road: '#c9a56b', roadEdge: '#8a6a3c',
    gold: '#ffd166', red: '#ff6b5e', white: '#f6f3e8', dark: '#17271f',
    rapid: '#8ee06a', splash: '#ff9b54', slow: '#7ad7ff', far: '#c9a2ff'
};

const circle = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};

const poly = (ctx, points, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
};

export function text(ctx, value, x, y, { size = 14, color = COLORS.white, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

// 塔の絵。(cx, cy) が中心、size がマスの大きさ
export function drawTower(ctx, kind, lv, cx, cy, size = CELL) {
    const u = size / 40;
    circle(ctx, cx, cy + 2 * u, 17 * u, 'rgba(0,0,0,.3)');
    circle(ctx, cx, cy, 16 * u, '#d9cfb8');
    circle(ctx, cx, cy, 13 * u, COLORS.dark);
    const color = COLORS[kind];
    if (kind === 'rapid') {
        // まめ矢：3つ並んだ豆の口
        for (const [x, y] of [[0, -6], [-6, 3], [6, 3]]) circle(ctx, cx + x * u, cy + y * u, 4.6 * u, color);
    } else if (kind === 'splash') {
        // どかん筒：太い筒と火
        ctx.fillStyle = color;
        ctx.fillRect(cx - 7 * u, cy - 6 * u, 14 * u, 14 * u);
        circle(ctx, cx, cy - 6 * u, 7 * u, color);
        circle(ctx, cx, cy - 6 * u, 3.5 * u, COLORS.dark);
    } else if (kind === 'slow') {
        // こおり花：6枚の花びら
        const petals = [[0, -8], [7, -4], [7, 4], [0, 8], [-7, 4], [-7, -4]];
        for (const [x, y] of petals) circle(ctx, cx + x * u, cy + y * u, 3.6 * u, color);
        circle(ctx, cx, cy, 4 * u, COLORS.white);
    } else {
        // 遠見やぐら：高い屋根と矢
        poly(ctx, [[cx, cy - 11 * u], [cx + 9 * u, cy - 1 * u], [cx - 9 * u, cy - 1 * u]], color);
        ctx.fillStyle = color;
        ctx.fillRect(cx - 6 * u, cy, 3 * u, 9 * u);
        ctx.fillRect(cx + 3 * u, cy, 3 * u, 9 * u);
        ctx.fillRect(cx - 6 * u, cy + 2 * u, 12 * u, 2.5 * u);
    }
    // 段の印
    for (let i = 0; i < lv; i++) circle(ctx, cx + (i - (lv - 1) / 2) * 7 * u, cy + 15 * u, 2.8 * u, COLORS.gold);
}

// 敵の絵。r はおよその半径
export function drawEnemy(ctx, type, x, y, r) {
    if (type === 'grunt') {
        circle(ctx, x, y, r, '#e86f8a');
        circle(ctx, x - r * 0.35, y - r * 0.15, r * 0.2, COLORS.dark);
        circle(ctx, x + r * 0.35, y - r * 0.15, r * 0.2, COLORS.dark);
    } else if (type === 'runner') {
        poly(ctx, [[x, y - r * 1.2], [x + r, y + r * 0.8], [x - r, y + r * 0.8]], '#ffd23f');
        circle(ctx, x, y + r * 0.1, r * 0.22, COLORS.dark);
    } else if (type === 'swarm') {
        circle(ctx, x, y, r, '#b58cff');
        circle(ctx, x, y - r * 0.2, r * 0.3, COLORS.dark);
    } else if (type === 'armor') {
        poly(ctx, [[x - r * 0.55, y - r], [x + r * 0.55, y - r], [x + r * 1.1, y], [x + r * 0.55, y + r], [x - r * 0.55, y + r], [x - r * 1.1, y]], '#c3ccd6');
        ctx.fillStyle = '#5b6673';
        ctx.fillRect(x - r * 0.7, y - r * 0.2, r * 1.4, r * 0.4);
    } else {
        poly(ctx, [[x - r, y - r * 0.4], [x - r * 1.1, y - r * 1.3], [x - r * 0.3, y - r * 0.85]], '#f6e7c1');
        poly(ctx, [[x + r, y - r * 0.4], [x + r * 1.1, y - r * 1.3], [x + r * 0.3, y - r * 0.85]], '#f6e7c1');
        circle(ctx, x, y, r, '#d6453d');
        circle(ctx, x - r * 0.35, y - r * 0.15, r * 0.18, COLORS.white);
        circle(ctx, x + r * 0.35, y - r * 0.15, r * 0.18, COLORS.white);
        ctx.fillStyle = COLORS.dark;
        ctx.fillRect(x - r * 0.45, y + r * 0.35, r * 0.9, r * 0.18);
    }
}

export const ENEMY_RADIUS = { grunt: 11, runner: 10, swarm: 7, armor: 12, boss: 17 };

export function drawGround(ctx, mapId) {
    for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
            ctx.fillStyle = (x + y) % 2 ? COLORS.grass : COLORS.grass2;
            ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
        }
    }
    const { points } = mapById(mapId);
    const line = (width, color) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'butt';
        ctx.beginPath();
        points.forEach(([x, y], i) => {
            const px = (x + 0.5) * CELL;
            const py = (y + 0.5) * CELL;
            if (i) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
        });
        ctx.stroke();
    };
    line(CELL * 0.86, COLORS.roadEdge);
    line(CELL * 0.72, COLORS.road);
    // 入口と出口の向き
    const { length } = pathOf(mapId);
    for (const [d, color] of [[1.4, COLORS.white], [length - 1.4, COLORS.red]]) {
        const p = pointAt(mapId, d);
        const x = p.x * CELL;
        const y = p.y * CELL;
        const s = CELL * 0.22;
        poly(ctx, [
            [x + p.dx * s, y + p.dy * s],
            [x - p.dx * s - p.dy * s, y - p.dy * s + p.dx * s],
            [x - p.dx * s + p.dy * s, y - p.dy * s - p.dx * s]
        ], color);
    }
}

function drawRange(ctx, x, y, range) {
    ctx.fillStyle = 'rgba(255,255,255,.14)';
    ctx.strokeStyle = 'rgba(255,255,255,.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc((x + 0.5) * CELL, (y + 0.5) * CELL, range * CELL, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
}

export const SHOT_TICKS = 6;

function drawShot(ctx, shot, age, reduce) {
    const k = age / SHOT_TICKS;
    const color = COLORS[shot.kind];
    if (shot.kind === 'slow') {
        if (reduce) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.7 * (1 - k);
        ctx.beginPath();
        ctx.arc(shot.x * CELL, shot.y * CELL, shot.radius * CELL * (0.4 + 0.6 * k), 0, Math.PI * 2);
        ctx.stroke();
    } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = shot.kind === 'far' ? 3 : 2;
        ctx.globalAlpha = 1 - k * 0.6;
        ctx.beginPath();
        ctx.moveTo(shot.x * CELL, shot.y * CELL);
        ctx.lineTo(shot.tx * CELL, shot.ty * CELL);
        ctx.stroke();
        if (shot.kind === 'splash') {
            ctx.globalAlpha = 0.45 * (1 - k);
            circle(ctx, shot.tx * CELL, shot.ty * CELL, shot.radius * CELL * (reduce ? 1 : 0.5 + 0.5 * k), color);
        }
    }
    ctx.globalAlpha = 1;
}

/**
 * 盤を描く
 *   select：{ x, y, kind? } 選んでいるマス。kind は建てる前の下見
 *   shots：{ ...撃った知らせ, born: 刻み }  clock：今の刻み
 */
export function drawBoard(ctx, state, { select = null, shots = [], clock = 0, banner = '', reduce = false } = {}) {
    drawGround(ctx, state.map);
    for (const tower of state.towers) drawTower(ctx, tower.kind, tower.lv, (tower.x + 0.5) * CELL, (tower.y + 0.5) * CELL);
    for (const enemy of state.enemies) {
        const p = pointAt(state.map, enemy.d);
        const r = ENEMY_RADIUS[enemy.type];
        // こつぶは重なって見えないので、少しずらす
        const offset = enemy.type === 'swarm' ? ((enemy.id % 3) - 1) * 5 : 0;
        const x = p.x * CELL + offset * Math.abs(p.dy);
        const y = p.y * CELL + offset * Math.abs(p.dx);
        drawEnemy(ctx, enemy.type, x, y, r);
        if (enemy.slowLeft > 0) {
            ctx.strokeStyle = COLORS.slow;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(x, y, r + 3, 0, Math.PI * 2);
            ctx.stroke();
        }
        if (enemy.hp < enemy.max) {
            const w = Math.max(16, r * 2);
            ctx.fillStyle = 'rgba(0,0,0,.6)';
            ctx.fillRect(x - w / 2, y - r - 8, w, 4);
            ctx.fillStyle = enemy.hp > enemy.max * 0.4 ? '#7dff7a' : COLORS.red;
            ctx.fillRect(x - w / 2, y - r - 8, w * Math.max(0, enemy.hp) / enemy.max, 4);
        }
    }
    if (select) {
        const tower = state.towers.find((t) => t.x === select.x && t.y === select.y);
        const kind = tower?.kind ?? select.kind;
        if (kind) drawRange(ctx, select.x, select.y, towerStats(kind, tower?.lv ?? 1).range);
        if (!tower && kind) {
            ctx.globalAlpha = 0.6;
            drawTower(ctx, kind, 1, (select.x + 0.5) * CELL, (select.y + 0.5) * CELL);
            ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = COLORS.gold;
        ctx.lineWidth = 3;
        ctx.strokeRect(select.x * CELL + 1.5, select.y * CELL + 1.5, CELL - 3, CELL - 3);
    }
    for (const shot of shots) {
        const age = clock - shot.born;
        if (age >= 0 && age < SHOT_TICKS) drawShot(ctx, shot, age, reduce);
    }
    if (banner) {
        ctx.fillStyle = 'rgba(0,0,0,.45)';
        ctx.fillRect(0, HEIGHT / 2 - 40, WIDTH, 80);
        text(ctx, banner, WIDTH / 2, HEIGHT / 2, { size: 44, color: COLORS.gold });
    }
}

// 面を選ぶボタンの小さな地図
export function drawMini(canvas, mapId) {
    const scale = canvas.width / WIDTH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    drawGround(ctx, mapId);
}

