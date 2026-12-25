/**
 * 盤の絵（Canvas 2D）。ctx と描くものの情報だけを受け取る
 * 駒は色と模様で見分ける：白は黒い点、黒は白い輪、赤は白い十字
 */
import { HALF, COIN_R, STRIKER_R, POCKET_AT, POCKET_R, BASE_Y, BASE_X } from './physics.js';

const EDGE = 1.1;

export function makeLayout(w, h, flip = false) {
    const s = Math.min(w, h) / (HALF * 2 * EDGE);
    const f = flip ? -1 : 1;
    return {
        w, h, s, flip,
        project: (x, y) => [w / 2 + x * s * f, h / 2 + y * s * f],
        world: (px, py) => ({ x: (px - w / 2) / s * f, y: (py - h / 2) / s * f })
    };
}

const circle = (ctx, [x, y], r) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
};
const line = (ctx, a, b) => {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.stroke();
};

export function drawCoin(ctx, p, r, color, alpha = 1) {
    const [x, y] = p;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(20, 8, 0, .35)';
    circle(ctx, [x + r * 0.12, y + r * 0.18], r);
    ctx.fill();
    ctx.fillStyle = { w: '#f7ecd2', b: '#2b2320', q: '#c4262e', s: '#3f7fd0' }[color];
    circle(ctx, p, r);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.strokeStyle = color === 'w' ? '#8a6a3c' : '#0d0907';
    ctx.stroke();
    ctx.strokeStyle = '#fff6e0';
    ctx.fillStyle = '#2b2320';
    if (color === 'b') {
        circle(ctx, p, r * 0.5);
        ctx.stroke();
    } else if (color === 'w') {
        circle(ctx, p, r * 0.3);
        ctx.fill();
    } else {
        line(ctx, [x - r * 0.45, y], [x + r * 0.45, y]);
        line(ctx, [x, y - r * 0.45], [x, y + r * 0.45]);
    }
    ctx.restore();
}

/** scene: { coins, striker: {x,y} | null, aim: {x,y,power} | null, pull: {from,to} | null } */
export function drawScene(ctx, L, scene) {
    const { project, s } = L;
    ctx.clearRect(0, 0, L.w, L.h);
    const rect = (half, color) => {
        ctx.fillStyle = color;
        ctx.fillRect(L.w / 2 - half * s, L.h / 2 - half * s, half * 2 * s, half * 2 * s);
    };
    rect(HALF * EDGE, '#5a3216');
    rect(HALF, '#efd39b');
    ctx.fillStyle = '#1b0f08';
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            circle(ctx, project(sx * POCKET_AT, sy * POCKET_AT), POCKET_R * s);
            ctx.fill();
        }
    }
    ctx.strokeStyle = '#8a5a2a';
    ctx.lineWidth = Math.max(1, 8 * s);
    for (const r of [190, 250]) {
        circle(ctx, project(0, 0), r * s);
        ctx.stroke();
    }
    for (const t of [-1, 1]) {
        for (const off of [-STRIKER_R, STRIKER_R]) {
            line(ctx, project(-BASE_X, t * BASE_Y + off), project(BASE_X, t * BASE_Y + off));
            line(ctx, project(t * BASE_Y + off, -BASE_X), project(t * BASE_Y + off, BASE_X));
        }
    }
    for (const c of scene.coins) drawCoin(ctx, project(c.x, c.y), COIN_R * s, c.c);
    const st = scene.striker;
    if (!st) return;
    drawCoin(ctx, project(st.x, st.y), STRIKER_R * s, 's');
    if (scene.aim) {
        const len = 200 + scene.aim.power * 1000;
        ctx.save();
        ctx.setLineDash([Math.max(3, 30 * s), Math.max(3, 26 * s)]);
        ctx.strokeStyle = '#a4161a';
        ctx.lineWidth = Math.max(2, 14 * s);
        line(ctx, project(st.x, st.y), project(st.x + scene.aim.x * len, st.y + scene.aim.y * len));
        ctx.restore();
    }
    if (scene.pull) {
        ctx.strokeStyle = 'rgba(40, 20, 8, .7)';
        ctx.lineWidth = Math.max(2, 16 * s);
        line(ctx, project(scene.pull.from.x, scene.pull.from.y), project(scene.pull.to.x, scene.pull.to.y));
        circle(ctx, project(scene.pull.to.x, scene.pull.to.y), Math.max(4, 30 * s));
        ctx.stroke();
    }
}
