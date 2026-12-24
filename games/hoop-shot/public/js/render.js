/**
 * コート・輪・板・球の描画（canvas）。投げる人の少し後ろから、ゴールを向いて見る
 */

import { spotOf, launch, moveBall, RIM, BALL, BOARD, SPOTS, RULES } from './game.js';

export const W = 360;
export const H = 480;
const FOCUS = 440;
const HORIZON = 250;

// 場所 index から見たときの、点の写し方
export function camera(index) {
    const s = spotOf(index);
    const eye = { x: s.x - s.f.x * 1.8, y: 2.7, z: s.z - s.f.z * 1.8 };
    return (x, y, z) => {
        const rx = x - eye.x;
        const rz = z - eye.z;
        const depth = rx * s.f.x + rz * s.f.z;
        if (depth < 0.2) return null;
        const k = FOCUS / depth;
        return { x: W / 2 + (rx * s.r.x + rz * s.r.z) * k, y: HORIZON - (y - eye.y) * k, k, depth };
    };
}

function path(ctx, project, points, close = false) {
    ctx.beginPath();
    let started = false;
    for (const p of points) {
        const q = project(...p);
        if (!q) continue;
        if (started) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
        started = true;
    }
    if (close) ctx.closePath();
}

const ring = (radius, y, cz = 0) => Array.from({ length: 33 }, (_, i) => [Math.cos(i / 32 * Math.PI * 2) * radius, y, cz + Math.sin(i / 32 * Math.PI * 2) * radius]);

function court(ctx, project) {
    ctx.fillStyle = '#2c1d14';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#b97a42';
    ctx.fillRect(0, HORIZON + 40, W, H - HORIZON - 40);
    ctx.strokeStyle = 'rgba(255, 255, 255, .7)';
    ctx.lineWidth = 2;
    path(ctx, project, [[-2.45, 0, -1.2], [-2.45, 0, 4.6], [2.45, 0, 4.6], [2.45, 0, -1.2]]);
    ctx.stroke();
    path(ctx, project, ring(1.8, 0, 4.6), true);
    ctx.stroke();
    path(ctx, project, ring(6, 0).slice(0, 17));
    ctx.stroke();
}

function goal(ctx, project) {
    ctx.strokeStyle = '#8a8f99';
    ctx.lineWidth = 6;
    path(ctx, project, [[0, 0, -0.9], [0, 3.1, -0.9], [0, 3.2, BOARD.z]]);
    ctx.stroke();
    const { half, low, high, z } = BOARD;
    path(ctx, project, [[-half, low, z], [half, low, z], [half, high, z], [-half, high, z]], true);
    ctx.fillStyle = 'rgba(236, 242, 248, .82)';
    ctx.fill();
    ctx.strokeStyle = '#c4453c';
    ctx.lineWidth = 2;
    ctx.stroke();
    path(ctx, project, [[-0.3, 3.05, z], [0.3, 3.05, z], [0.3, 3.5, z], [-0.3, 3.5, z]], true);
    ctx.stroke();
}

function rim(ctx, project) {
    ctx.strokeStyle = 'rgba(246, 248, 251, .75)';
    ctx.lineWidth = 1;
    const top = ring(RIM.r, RIM.y);
    for (let i = 0; i < 32; i += 3) {
        path(ctx, project, [top[i], [top[i + 3]?.[0] * 0.55 || 0, RIM.y - 0.4, top[i + 3]?.[2] * 0.55 || 0]]);
        ctx.stroke();
    }
    path(ctx, project, ring(RIM.r * 0.55, RIM.y - 0.4), true);
    ctx.stroke();
    path(ctx, project, top, true);
    ctx.strokeStyle = '#ff7a2e';
    ctx.lineWidth = 4;
    ctx.stroke();
}

export function drawBall(ctx, project, x, y, z) {
    const p = project(x, y, z);
    if (!p) return;
    const shade = project(x, 0, z);
    if (shade) {
        ctx.fillStyle = 'rgba(0, 0, 0, .3)';
        ctx.beginPath();
        ctx.ellipse(shade.x, shade.y, BALL * shade.k, BALL * shade.k * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    const r = BALL * p.k;
    ctx.fillStyle = '#e88a2c';
    ctx.strokeStyle = '#5a2f10';
    ctx.lineWidth = Math.max(1, r / 10);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - r, p.y);
    ctx.lineTo(p.x + r, p.y);
    ctx.moveTo(p.x, p.y - r);
    ctx.lineTo(p.x, p.y + r);
    ctx.stroke();
}

function text(ctx, value, x, y, size = 15, color = '#f6f8fb', align = 'center') {
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, .65)';
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
}

// 左の端の、強さの目盛り。now：引いている強さ / last：前に投げた強さ
function gauge(ctx, now, last) {
    ctx.fillStyle = 'rgba(0, 0, 0, .4)';
    ctx.fillRect(10, 200, 14, 200);
    if (now !== null) {
        ctx.fillStyle = '#ffd35c';
        ctx.fillRect(10, 400 - now * 200, 14, now * 200);
    }
    if (last !== null) {
        ctx.fillStyle = '#f6f8fb';
        ctx.fillRect(6, 399 - last * 200, 22, 3);
    }
    text(ctx, '強さ', 17, 415, 11);
}

// drag：引いている途中の { power, aim }
export function draw(ctx, state, drag = null) {
    const project = camera(state.shot);
    court(ctx, project);
    goal(ctx, project);
    const ball = state.ball;
    const spot = spotOf(state.shot);
    const behind = ball && ball.y < RIM.y && ball.made;
    if (behind) drawBall(ctx, project, ball.x, ball.y, ball.z);
    rim(ctx, project);
    if (ball && !behind) drawBall(ctx, project, ball.x, ball.y, ball.z);
    if (!ball) drawBall(ctx, project, spot.x, 2, spot.z);

    const rule = RULES[state.level];
    if (drag && rule.guide) {
        const ghost = launch(state.shot, drag.power, drag.aim, rule.assist);
        // 輪に届くまでのおよその刻みの、guide の割合だけを点で見せる
        const frames = Math.round(62 * rule.guide);
        ctx.fillStyle = 'rgba(255, 255, 255, .85)';
        for (let i = 1; i <= frames && !ghost.done; i++) {
            moveBall(ghost);
            const p = i % 4 === 0 && project(ghost.x, ghost.y, ghost.z);
            if (!p) continue;
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    gauge(ctx, drag ? drag.power : null, state.lastPower);
    const side = spot.deg === 0 ? '正面' : `${spot.deg < 0 ? '左' : '右'}${Math.abs(spot.deg)}°`;
    text(ctx, `${state.shot + 1}本目/${SPOTS.length}　${spot.dist}m　${side}`, W / 2, 20, 15);
    if (state.mode === 'versus') text(ctx, state.turn === 0 ? 'あなたの番' : 'CPU の番', W / 2, 44, 16, '#ffd35c');
    if (state.sub === 'aim' && !drag) text(ctx, '上へ弾いて放す', W / 2, H - 22, 14);
}

export function drawResult(ctx, value) {
    text(ctx, value, W / 2, 330, 30, '#ffd35c');
}
