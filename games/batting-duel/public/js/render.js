/**
 * 球場・球・打撃板の描画（canvas）。上は打者の目線（打球のあとは上から見た球場）、下は打撃板
 */

import { ballPath, fence, PITCHES, RANGE } from './game.js';

export const W = 360;
export const H = 500;
export const VIEW = 318;
export const PAD = { top: 326, cx: 180, cy: 412, ux: 74, uy: 52 };
const ZONE = { cx: 180, cy: 220, u: 46 };
const MOUND = { x: 180, y: 96 };

export const padToZone = (px, py) => {
    const clamp = (v) => Math.round(Math.max(-RANGE, Math.min(RANGE, v)) * 100);
    return { x: clamp((px - PAD.cx) / PAD.ux), y: clamp((py - PAD.cy) / PAD.uy) };
};

function text(ctx, value, x, y, size = 15, color = '#f6f8fb', align = 'center') {
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, .6)';
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
}

function circle(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

function poly(ctx, points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
}

// 打者の目線の球の位置
export function screenBall(pitch, k) {
    const path = ballPath(pitch, Math.min(1.1, k));
    const near = Math.max(0, k) ** 1.6;
    const tx = ZONE.cx + path.x * ZONE.u;
    const ty = ZONE.cy + path.y * ZONE.u;
    return { x: MOUND.x + (tx - MOUND.x) * near, y: MOUND.y + (ty - MOUND.y) * near, r: 3 + 8 * k * k };
}

function stadium(ctx) {
    ctx.fillStyle = '#2b5b84';
    ctx.fillRect(0, 0, W, 60);
    ctx.fillStyle = '#163b52';
    ctx.fillRect(0, 46, W, 18);
    ctx.fillStyle = '#2f7d46';
    ctx.fillRect(0, 64, W, VIEW - 64);
    ctx.fillStyle = '#b9804a';
    ctx.beginPath();
    ctx.ellipse(MOUND.x, MOUND.y + 22, 40, 12, 0, 0, Math.PI * 2);
    ctx.ellipse(180, 304, 150, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    poly(ctx, [[152, 292], [208, 292], [208, 302], [180, 314], [152, 302]], '#f6f8fb');
}

function pitcher(ctx, throwing) {
    ctx.fillStyle = '#e8eef4';
    ctx.fillRect(MOUND.x - 8, MOUND.y - 4, 16, 24);
    circle(ctx, MOUND.x, MOUND.y - 12, 8, '#e8c39a');
    ctx.fillStyle = '#c4453c';
    ctx.fillRect(MOUND.x - 9, MOUND.y - 20, 18, 5);
    circle(ctx, MOUND.x + (throwing ? -14 : 12), MOUND.y + (throwing ? -8 : 6), 5, '#7a4a25');
}

function zoneFrame(ctx) {
    ctx.strokeStyle = 'rgba(255, 255, 255, .7)';
    ctx.lineWidth = 2;
    ctx.strokeRect(ZONE.cx - ZONE.u, ZONE.cy - ZONE.u, ZONE.u * 2, ZONE.u * 2);
}

function counts(ctx, state) {
    [['B', state.balls, 3, '#5bd17a'], ['S', state.strikes, 2, '#ffd35c'], ['O', state.outs, 2, '#ff6b5c']].forEach(([name, n, max, color], i) => {
        text(ctx, name, 14, 14 + i * 15, 12);
        for (let j = 0; j < max; j++) circle(ctx, 30 + j * 13, 14 + i * 15, 5, j < n ? color : 'rgba(0, 0, 0, .45)');
    });
    [[332, 20], [314, 6], [296, 20]].forEach(([x, y], i) => poly(ctx, [[x, y], [x + 9, y + 9], [x, y + 18], [x - 9, y + 9]], state.bases[i] ? '#ffd35c' : 'rgba(0, 0, 0, .45)'));
}

// 上から見た球場と打球
function field(ctx, state, k) {
    const { ball } = state.last;
    const home = { x: 180, y: 296 };
    const spot = (dir, dist) => [home.x + Math.sin(dir * Math.PI / 180) * dist * 2.1, home.y - Math.cos(dir * Math.PI / 180) * dist * 2.1];
    ctx.fillStyle = '#163b52';
    ctx.fillRect(0, 0, W, VIEW);
    const arc = [];
    for (let d = -45; d <= 45; d += 5) arc.push(spot(d, fence(d)));
    poly(ctx, [[home.x, home.y], ...arc], '#2f7d46');
    ctx.strokeStyle = '#ffd35c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    arc.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    poly(ctx, [[home.x, home.y], spot(45, 27), spot(0, 38), spot(-45, 27)], '#b9804a');
    for (const [dir, dist] of [[-33, 35], [-11, 44], [11, 44], [33, 35], [-29, 76], [0, 76], [29, 76]]) circle(ctx, ...spot(dir, dist), 5, '#e8eef4');
    const dir = Math.max(-75, Math.min(75, ball.dir));
    const [x, y] = spot(dir, ball.dist * k);
    circle(ctx, x, y, 4, 'rgba(0, 0, 0, .4)');
    const height = ball.angle > 8 ? Math.sin(Math.PI * k) * Math.min(80, ball.angle * 1.4) : 0;
    circle(ctx, x, y - height, 6, '#fff');
    text(ctx, `${ball.dist} m`, 320, 296, 14);
}

function pad(ctx, state) {
    ctx.fillStyle = '#10241b';
    ctx.fillRect(0, VIEW, W, H - VIEW);
    ctx.fillStyle = 'rgba(255, 255, 255, .08)';
    ctx.fillRect(PAD.cx - PAD.ux * RANGE, PAD.cy - PAD.uy * RANGE, PAD.ux * RANGE * 2, PAD.uy * RANGE * 2);
    ctx.strokeStyle = '#f6f8fb';
    ctx.lineWidth = 2;
    ctx.strokeRect(PAD.cx - PAD.ux, PAD.cy - PAD.uy, PAD.ux * 2, PAD.uy * 2);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255, 255, 255, .25)';
    for (const t of [-1 / 3, 1 / 3]) {
        ctx.strokeRect(PAD.cx + t * PAD.ux, PAD.cy - PAD.uy, 0, PAD.uy * 2);
        ctx.strokeRect(PAD.cx - PAD.ux, PAD.cy + t * PAD.uy, PAD.ux * 2, 0);
    }
    text(ctx, state.half === 0 ? '打撃板（打つ場所を押す）' : '打撃板（投げる場所を押す）', PAD.cx, H - 10, 12, '#cfdbe4');
}

// guide：'always'（球の来る場所と合図を出す）・'late'（途中から出す）・'none'
export function draw(ctx, state, { guide = 'none', still = false } = {}) {
    const p = state.pitch;
    const last = state.sub === 'result' ? state.last : null;
    if (last?.type === 'hit') {
        const done = still ? 1 : Math.min(1, (state.resultFrames - state.wait) / (state.resultFrames * 0.7));
        field(ctx, state, done);
    } else {
        stadium(ctx);
        pitcher(ctx, state.sub === 'pitch' && p.t < 12);
        zoneFrame(ctx);
        if (p && state.sub === 'pitch') {
            const k = p.t / p.T;
            if (state.half === 0 && (guide === 'always' || (guide === 'late' && k > 0.55))) {
                const x = ZONE.cx + p.x * ZONE.u;
                const y = ZONE.cy + p.y * ZONE.u;
                ctx.strokeStyle = '#ffd35c';
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(x, y, 12, 0, Math.PI * 2);
                ctx.stroke();
                if (guide === 'always') {
                    ctx.beginPath();
                    ctx.arc(x, y, 12 + Math.max(0, 1 - k) * 46, 0, Math.PI * 2);
                    ctx.stroke();
                }
            }
            const b = screenBall(p, k);
            circle(ctx, b.x, b.y, b.r, '#fff');
            circle(ctx, b.x - b.r * 0.4, b.y - b.r * 0.2, b.r * 0.18, '#d0453f');
        }
        if (p && last) {
            const b = screenBall(p, 1);
            circle(ctx, b.x, b.y, b.r, 'rgba(255, 255, 255, .75)');
        }
        counts(ctx, state);
    }
    pad(ctx, state);
    // 振った場所
    if (p?.swung && state.half === 0) {
        const x = PAD.cx + p.swung.x * PAD.ux;
        const y = PAD.cy + p.swung.y * PAD.uy;
        ctx.strokeStyle = '#ffd35c';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 14, 0, Math.PI * 2);
        ctx.moveTo(x - 20, y);
        ctx.lineTo(x + 20, y);
        ctx.moveTo(x, y - 20);
        ctx.lineTo(x, y + 20);
        ctx.stroke();
    }
    if (last) {
        text(ctx, last.text, W / 2, 150, 30, last.type === 'hit' && last.ball.result === 'homer' ? '#ffd35c' : '#f6f8fb');
        if (last.runs) text(ctx, `${last.side === 0 ? 'あなた' : 'CPU'}に ${last.runs} 点`, W / 2, 186, 20, '#ffd35c');
        if (p && last.type !== 'hit') text(ctx, PITCHES[p.kind].name, W / 2, 118, 15);
    }
    if (state.sub === 'change') text(ctx, state.half === 0 ? `${state.inning}回の攻撃` : '守りです', W / 2, 150, 30);
    if (state.sub === 'ready') text(ctx, state.half === 0 ? '球が来ます' : 'CPU が打席に入ります', W / 2, 150, 17);
    if (state.sub === 'choose') text(ctx, '球種を選んで、投げる場所を押す', W / 2, 150, 17);
}

