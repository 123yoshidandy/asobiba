/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { W, H, HIT_RADIUS, BOSSES } from './game.js';

export const COLORS = { bg: '#0a1030', gold: '#ffd166', text: '#f3f8ff', muted: '#9fb4dd', red: '#ff4d8d', ship: '#59d5e0' };

const poly = (ctx, x, y, points, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([px, py], i) => (i ? ctx.lineTo(x + px, y + py) : ctx.moveTo(x + px, y + py)));
    ctx.closePath();
    ctx.fill();
};
const dot = (ctx, x, y, r, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
};

export function text(ctx, value, x, y, { size = 14, color = COLORS.text, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

// 自機。まん中の白い点（赤い縁）が当たり判定
export function drawShip(ctx, x, y) {
    poly(ctx, x, y, [[0, -18], [7, -2], [18, 10], [16, 14], [6, 10], [0, 14], [-6, 10], [-16, 14], [-18, 10], [-7, -2]], COLORS.ship);
    poly(ctx, x, y, [[0, -12], [5, 3], [0, 8], [-5, 3]], '#e8fbff');
    poly(ctx, x, y, [[-4, 13], [4, 13], [0, 22]], '#ff9a5a');
    dot(ctx, x, y, HIT_RADIUS + 1.5, COLORS.red);
    dot(ctx, x, y, HIT_RADIUS - 0.5, '#ffffff');
}

export function drawEnemy(ctx, kind, x, y) {
    switch (kind) {
        case 'drone':
            poly(ctx, x, y, [[0, 13], [13, -8], [0, -3], [-13, -8]], '#ff8a5c');
            dot(ctx, x, y - 1, 3.5, '#fff1c2');
            break;
        case 'weaver':
            poly(ctx, x, y, [[0, -13], [13, 0], [0, 13], [-13, 0]], '#b487ff');
            dot(ctx, x, y, 4.5, '#2a1650');
            break;
        case 'dasher':
            poly(ctx, x, y, [[0, 16], [8, -12], [0, -7], [-8, -12]], '#ffd166');
            poly(ctx, x, y, [[0, 6], [4, -4], [-4, -4]], '#7a4b00');
            break;
        case 'turret':
            poly(ctx, x, y, [[-12, -18], [12, -18], [18, 0], [12, 18], [-12, 18], [-18, 0]], '#6fbf73');
            dot(ctx, x, y, 8, '#1f4d24');
            dot(ctx, x, y, 3.5, '#eaffea');
            break;
        default:
            dot(ctx, x, y, 20, '#e56ba6');
            dot(ctx, x, y, 13, '#3b1030');
            dot(ctx, x, y, 6, '#ffd2e8');
    }
}

export function drawBoss(ctx, stage, x, y) {
    if (stage === 1) {
        poly(ctx, x, y, [[-38, -12], [-14, -30], [14, -30], [38, -12], [28, 24], [0, 36], [-28, 24]], '#c0564b');
        poly(ctx, x, y, [[-6, -18], [0, -48], [6, -18]], '#ffd166');
        dot(ctx, x - 14, y + 4, 7, '#fff1c2');
        dot(ctx, x + 14, y + 4, 7, '#fff1c2');
    } else if (stage === 2) {
        dot(ctx, x, y, 36, '#4b63c9');
        dot(ctx, x, y, 27, '#8fb0ff');
        dot(ctx, x, y, 17, '#f3f8ff');
        dot(ctx, x, y, 9, '#c2185b');
    } else {
        const star = [];
        for (let i = 0; i < 16; i++) {
            const a = i * Math.PI / 8;
            const r = i % 2 ? 28 : 46;
            star.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        poly(ctx, x, y, star, '#e0a63a');
        dot(ctx, x, y, 22, '#5a2a78');
        poly(ctx, x, y, [[-14, 6], [-14, -10], [-7, -2], [0, -14], [7, -2], [14, -10], [14, 6]], '#ffe58a');
    }
}

export function drawBullet(ctx, x, y, r = 5) {
    dot(ctx, x, y, r, COLORS.red);
    dot(ctx, x, y, r * 0.5, '#ffffff');
}

export function drawDrop(ctx, x, y) {
    dot(ctx, x, y, 11, COLORS.gold);
    text(ctx, 'P', x, y + 0.5, { size: 14, color: '#4a3000' });
}

export function drawShot(ctx, x, y) {
    ctx.fillStyle = '#bff6ff';
    ctx.fillRect(x - 2, y - 7, 4, 14);
}

function stars(ctx, scroll) {
    // 見た目だけの星。位置は番号から決める
    for (let i = 0; i < 60; i++) {
        const speed = 0.3 + (i % 3) * 0.45;
        const x = (i * 137.5) % W;
        const y = (i * 211.7 + scroll * speed) % H;
        ctx.fillStyle = i % 3 === 2 ? 'rgba(255, 255, 255, .7)' : 'rgba(160, 190, 255, .35)';
        ctx.fillRect(x, y, 2, 2);
    }
}

export function drawField(ctx, state, { blasts = [], banner = '', sub = '', reduce = false } = {}) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);
    stars(ctx, reduce ? 0 : state.frame);
    for (const s of state.shots) drawShot(ctx, s.x, s.y);
    for (const d of state.drops) drawDrop(ctx, d.x, d.y);
    for (const e of state.enemies) drawEnemy(ctx, e.kind, e.x, e.y);
    if (state.boss) drawBoss(ctx, state.stage, state.boss.x, state.boss.y);
    for (const b of blasts) {
        ctx.strokeStyle = `rgba(255, 209, 102, ${1 - b.age / 20})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 6 + b.age * b.size, 0, Math.PI * 2);
        ctx.stroke();
    }
    const p = state.player;
    // 無敵の間は半透明（動きを減らす設定でも分かる）
    ctx.globalAlpha = p.inv && (reduce || Math.floor(p.inv / 6) % 2) ? 0.45 : 1;
    if (p.lives > 0) drawShip(ctx, p.x, p.y);
    ctx.globalAlpha = 1;
    for (const b of state.bullets) drawBullet(ctx, b.x, b.y, b.r);
    if (state.boss) {
        ctx.fillStyle = 'rgba(255, 255, 255, .18)';
        ctx.fillRect(20, 8, W - 40, 7);
        ctx.fillStyle = COLORS.red;
        ctx.fillRect(20, 8, (W - 40) * Math.max(0, state.boss.hp / state.boss.max), 7);
        text(ctx, BOSSES[state.stage - 1].name, W / 2, 25, { size: 11, color: COLORS.muted });
    }
    if (banner) {
        text(ctx, banner, W / 2, H * 0.42, { size: 40, color: COLORS.gold });
        if (sub) text(ctx, sub, W / 2, H * 0.42 + 38, { size: 15 });
    }
}
