/**
 * 箱と果物の描画（canvas）。果物は色に加えて、形の飾り（へた・つぶ・すじ）でも見分けられる。向きの sin・cos は見た目だけに使う
 */

import { FRUITS, W, H, LINE, DROP_Y, clampX, fruitAt, landingY, radiusOf, danger } from './game.js';

export const STRIP = 44;                 // 上の帯（つぎ・育つ順）
export const GEO = { W, H: H + STRIP };
export const COLORS = { bg: '#2a1a12', box: '#fff3dc', wall: '#b9783f', ink: '#3a2416', text: '#fff6e8', muted: '#d5b89a', gold: '#ffd166' };
const SKIN = ['#d8324a', '#f2566b', '#8356b8', '#c23c86', '#f7992b', '#e2661f', '#c9242b', '#c9d455', '#ffb0a8', '#8fcf72', '#2f8f4a'];
const FONT = "'Hiragino Sans', 'Noto Sans JP', sans-serif";

export function text(ctx, value, x, y, { size = 14, color = COLORS.text, align = 'center', stroke = COLORS.ink } = {}) {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = stroke;
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
    ctx.restore();
}

function oval(ctx, x, y, rx, ry, turn = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
}

const leaf = (ctx, x, y, r, turn) => {
    ctx.fillStyle = '#4f9a3c';
    oval(ctx, x, y, r * 0.3, r * 0.14, turn);
    ctx.fill();
};

function stem(ctx, r) {
    ctx.strokeStyle = '#6b4a22';
    ctx.lineWidth = Math.max(2, r * 0.09);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.55);
    ctx.quadraticCurveTo(r * 0.05, -r * 0.85, r * 0.25, -r * 0.92);
    ctx.stroke();
}

// 果物ごとの飾り（中心が原点）
const DECOR = [
    (ctx, r) => { stem(ctx, r); leaf(ctx, r * 0.45, -r * 0.82, r, 0.4); },
    (ctx, r) => {
        ctx.fillStyle = '#ffe9a8';
        for (const [x, y] of [[-0.45, -0.1], [0, -0.2], [0.45, -0.1], [-0.25, 0.25], [0.25, 0.25], [0, 0.58]]) { oval(ctx, x * r, y * r, r * 0.07, r * 0.11); ctx.fill(); }
        for (const t of [-0.6, 0, 0.6]) leaf(ctx, t * r * 0.45, -r * 0.66, r * 1.1, t + Math.PI / 2);
    },
    (ctx, r) => {
        ctx.strokeStyle = 'rgba(255,255,255,.45)';
        ctx.lineWidth = r * 0.07;
        for (const [x, y] of [[-0.34, -0.18], [0.34, -0.18], [0, 0.1], [-0.3, 0.42], [0.3, 0.42], [0, -0.45]]) { oval(ctx, x * r, y * r, r * 0.25, r * 0.25); ctx.stroke(); }
        stem(ctx, r);
    },
    (ctx, r) => {
        ctx.strokeStyle = 'rgba(80,10,50,.55)';
        ctx.lineWidth = r * 0.08;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.8);
        ctx.quadraticCurveTo(-r * 0.45, 0, 0, r * 0.8);
        ctx.stroke();
        stem(ctx, r);
    },
    (ctx, r) => {
        ctx.fillStyle = 'rgba(160,70,0,.45)';
        for (const [x, y] of [[-0.5, 0], [-0.25, 0.4], [0.2, 0.5], [0.5, 0.15], [0.15, 0.1], [-0.15, -0.1], [0.45, -0.3], [-0.45, -0.35]]) { oval(ctx, x * r, y * r, r * 0.045, r * 0.045); ctx.fill(); }
        stem(ctx, r);
        leaf(ctx, -r * 0.22, -r * 0.62, r * 1.2, -0.3);
    },
    (ctx, r) => {
        ctx.fillStyle = '#56733a';
        for (let i = 0; i < 4; i++) {
            ctx.save();
            ctx.translate(0, -r * 0.55);
            ctx.rotate(i * Math.PI / 2 + Math.PI / 4);
            oval(ctx, r * 0.2, 0, r * 0.24, r * 0.15);
            ctx.fill();
            ctx.restore();
        }
    },
    (ctx, r) => { stem(ctx, r); leaf(ctx, -r * 0.24, -r * 0.7, r * 1.1, -0.5); },
    (ctx, r) => {
        ctx.fillStyle = 'rgba(120,100,30,.45)';
        for (let i = 0; i < 18; i++) {
            const a = i * 2.4;
            const d = r * (0.18 + (i % 6) * 0.11);
            oval(ctx, Math.cos(a) * d, Math.sin(a) * d, r * 0.025, r * 0.025);
            ctx.fill();
        }
        stem(ctx, r);
    },
    (ctx, r) => {
        ctx.strokeStyle = '#e8657a';
        ctx.lineWidth = r * 0.07;
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.7);
        ctx.quadraticCurveTo(r * 0.4, -r * 0.1, 0, r * 0.82);
        ctx.stroke();
        leaf(ctx, r * 0.2, -r * 0.74, r, -0.4);
        leaf(ctx, -r * 0.2, -r * 0.74, r, 0.4);
    },
    (ctx, r) => {
        ctx.strokeStyle = 'rgba(245,250,215,.75)';
        ctx.lineWidth = r * 0.035;
        for (const k of [-0.55, 0, 0.55]) {
            const half = Math.sqrt(1 - k * k) * r * 0.9;
            ctx.beginPath();
            ctx.moveTo(-half, k * r * 0.9);
            ctx.quadraticCurveTo(0, k * r * 0.9 + r * 0.25, half, k * r * 0.9);
            ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(k * r * 0.9, -half);
            ctx.quadraticCurveTo(k * r * 0.9 + r * 0.25, 0, k * r * 0.9, half);
            ctx.stroke();
        }
        stem(ctx, r);
    },
    (ctx, r) => {
        ctx.strokeStyle = '#12452a';
        ctx.lineWidth = r * 0.1;
        ctx.lineJoin = 'round';
        for (const k of [-0.6, -0.2, 0.2, 0.6]) {
            const half = Math.sqrt(1 - k * k) * r * 0.94;
            ctx.beginPath();
            for (let i = 0; i <= 6; i++) {
                const y = -half + (half * 2 * i) / 6;
                const x = k * r + (i % 2 ? 1 : -1) * r * 0.06;
                if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
            }
            ctx.stroke();
        }
    }
];

export function drawFruit(ctx, level, x, y, r, angle = 0) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = SKIN[level];
    oval(ctx, 0, 0, r, r);
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.05);
    ctx.strokeStyle = 'rgba(60,25,10,.4)';
    ctx.stroke();
    DECOR[level](ctx, r);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    oval(ctx, x - r * 0.4, y - r * 0.42, r * 0.2, r * 0.13, -0.7);
    ctx.fill();
}

function drawStrip(ctx, game) {
    text(ctx, 'つぎ', 6, 22, { size: 13, color: COLORS.muted, align: 'left' });
    const next = fruitAt(game.seed, game.n + 1);
    drawFruit(ctx, next, 60, 24, Math.min(17, FRUITS[next].r * 0.85 + 2));
    // 育つ順（できた所までは、はっきり）
    let x = 92;
    for (let level = 0; level < FRUITS.length; level++) {
        const r = 6 + level * 0.8;
        ctx.globalAlpha = level <= Math.max(game.best, 4) ? 1 : 0.4;
        drawFruit(ctx, level, x + r, 24, r);
        x += r * 2 + 2;
    }
    ctx.globalAlpha = 1;
}

/**
 * 画面全体を描く。aim は落とす位置（null なら出さない）、rings はくっついたときの輪 [{ x, y, r, k }]
 */
export function drawBoard(ctx, game, { aim = null, rings = [], banner = '' } = {}) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, GEO.W, GEO.H);
    drawStrip(ctx, game);
    ctx.save();
    ctx.translate(0, STRIP);
    ctx.fillStyle = COLORS.box;
    ctx.fillRect(0, 0, W, H);
    const risk = danger(game);
    if (risk > 0.1) {
        ctx.fillStyle = `rgba(232,70,60,${(risk * 0.3).toFixed(3)})`;
        ctx.fillRect(0, 0, W, LINE);
    }
    ctx.strokeStyle = risk > 0.1 ? '#d8322b' : 'rgba(185,120,63,.7)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 7]);
    ctx.beginPath();
    ctx.moveTo(0, LINE);
    ctx.lineTo(W, LINE);
    ctx.stroke();
    if (aim !== null && game.phase === 'play') {
        const level = fruitAt(game.seed, game.n);
        const r = FRUITS[level].r;
        const x = clampX(aim, level);
        const y = landingY(game, x, level);
        ctx.strokeStyle = 'rgba(120,70,30,.55)';
        ctx.beginPath();
        ctx.moveTo(x, DROP_Y + r);
        ctx.lineTo(x, Math.max(DROP_Y + r, y - r));
        ctx.stroke();
        oval(ctx, x, y, r, r);
        ctx.stroke();
        ctx.globalAlpha = game.cooldown > 0 ? 0.35 : 1;
        drawFruit(ctx, level, x, DROP_Y, r);
        ctx.globalAlpha = 1;
    }
    ctx.setLineDash([]);
    for (const f of game.fruits) drawFruit(ctx, f.level, f.x, f.y, radiusOf(f), f.angle);
    for (const ring of rings) {
        ctx.strokeStyle = `rgba(255,170,40,${ring.k.toFixed(3)})`;
        ctx.lineWidth = 4;
        oval(ctx, ring.x, ring.y, ring.r * (1.5 - ring.k * 0.5), ring.r * (1.5 - ring.k * 0.5));
        ctx.stroke();
    }
    if (risk > 0.1) text(ctx, `あふれそう ${Math.ceil((1 - risk) * 3)}`, W / 2, LINE + 16, { size: 16, color: '#ffd8d0' });
    ctx.strokeStyle = COLORS.wall;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(3, 0);
    ctx.lineTo(3, H - 3);
    ctx.lineTo(W - 3, H - 3);
    ctx.lineTo(W - 3, 0);
    ctx.stroke();
    if (banner) text(ctx, banner, W / 2, H / 2, { size: 72, color: COLORS.gold });
    ctx.restore();
}
