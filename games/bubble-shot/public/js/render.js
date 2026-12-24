/**
 * 描画（canvas。ゲーム画面も遊び方の図も同じ部品）。玉は、色と模様の両方で見分けられる
 */

import { cellXY, DEAD_Y, H, R, SHOOTER, W, ceilingY } from './game.js';

export const COLORS = {
    bg: '#0d1530', bg2: '#1d2c5c', text: '#eef4ff', muted: '#a9b8da', gold: '#ffc857', red: '#ff6b5e',
    balls: ['#e8505b', '#3f7fe0', '#2fa563', '#f2c230', '#9a5bd6', '#35bfd0']
};

export function label(ctx, text, x, y, color = COLORS.text, size = 13, align = 'center') {
    ctx.save();
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
    ctx.restore();
}

// 模様：点・輪・三角・十字・星・2本線
function pattern(ctx, color, x, y, r) {
    const s = r * 0.46;
    ctx.fillStyle = 'rgba(255, 255, 255, .92)';
    ctx.strokeStyle = 'rgba(255, 255, 255, .92)';
    ctx.lineWidth = r * 0.17;
    ctx.lineCap = 'round';
    ctx.beginPath();
    switch (color) {
        case 0: ctx.arc(x, y, s * 0.72, 0, Math.PI * 2); ctx.fill(); break;
        case 1: ctx.arc(x, y, s, 0, Math.PI * 2); ctx.stroke(); break;
        case 2: ctx.moveTo(x, y - s * 1.15); ctx.lineTo(x + s, y + s * 0.65); ctx.lineTo(x - s, y + s * 0.65); ctx.closePath(); ctx.fill(); break;
        case 3: ctx.moveTo(x - s, y); ctx.lineTo(x + s, y); ctx.moveTo(x, y - s); ctx.lineTo(x, y + s); ctx.stroke(); break;
        case 4:
            for (let i = 0; i < 10; i++) {
                const angle = -Math.PI / 2 + i * Math.PI / 5;
                const d = i % 2 ? s * 0.5 : s * 1.2;
                ctx.lineTo(x + Math.cos(angle) * d, y + Math.sin(angle) * d);
            }
            ctx.closePath();
            ctx.fill();
            break;
        default:
            ctx.moveTo(x - s, y - s * 0.45); ctx.lineTo(x + s, y - s * 0.45);
            ctx.moveTo(x - s, y + s * 0.45); ctx.lineTo(x + s, y + s * 0.45);
            ctx.stroke();
    }
}

export function drawBall(ctx, x, y, color, r = R, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = COLORS.balls[color];
    ctx.beginPath();
    ctx.arc(x, y, r - 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, .35)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255, 255, 255, .28)';
    ctx.beginPath();
    ctx.arc(x - r * 0.38, y - r * 0.42, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    pattern(ctx, color, x, y, r);
    ctx.restore();
}

// 狙いの道筋（点線）と、着く場所の印
export function drawGuide(ctx, state, path, color) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, .7)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.setLineDash([1, 10]);
    ctx.beginPath();
    path.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
    ctx.setLineDash([]);
    const at = cellXY(state, path.cell.r, path.cell.c);
    drawBall(ctx, at.x, at.y, color, R, 0.4);
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(at.x, at.y, R - 1, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
}

// 天井・負けの線・盤の玉
export function drawField(ctx, state, { danger = false } = {}) {
    ctx.fillStyle = 'rgba(0, 0, 0, .28)';
    ctx.fillRect(0, 0, W, H);
    const top = ceilingY(state);
    if (top > 0) {
        ctx.fillStyle = '#56618a';
        ctx.fillRect(0, 0, W, top);
        ctx.strokeStyle = 'rgba(0, 0, 0, .3)';
        ctx.lineWidth = 3;
        for (let x = -top; x < W; x += 18) {
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x + top, 0);
            ctx.stroke();
        }
    }
    ctx.fillStyle = '#c4cdea';
    ctx.fillRect(0, top, W, 2);
    ctx.save();
    ctx.strokeStyle = danger ? COLORS.red : 'rgba(255, 107, 94, .55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(0, DEAD_Y);
    ctx.lineTo(W, DEAD_Y);
    ctx.stroke();
    ctx.restore();
    state.rows.forEach((row, r) => row.forEach((color, c) => {
        if (color < 0) return;
        const p = cellXY(state, r, c);
        drawBall(ctx, p.x, p.y, color);
    }));
}

export const NEXT_AT = Object.freeze({ x: SHOOTER.x - 74, y: SHOOTER.y + 18 });

// 発射台と、今の玉・次の玉。count は天井が下がるまでの残り
export function drawShooter(ctx, current, next, count) {
    ctx.fillStyle = '#2b3a68';
    ctx.beginPath();
    ctx.arc(SHOOTER.x, SHOOTER.y + 6, R + 10, 0, Math.PI * 2);
    ctx.fill();
    if (current !== null) drawBall(ctx, SHOOTER.x, SHOOTER.y, current);
    if (next !== null) {
        drawBall(ctx, NEXT_AT.x, NEXT_AT.y, next, R * 0.8);
        label(ctx, 'つぎ ⇄', NEXT_AT.x, NEXT_AT.y + 24, COLORS.muted, 11);
    }
    if (count !== null) {
        label(ctx, 'さがるまで', SHOOTER.x + 92, SHOOTER.y + 8, COLORS.muted, 11);
        label(ctx, `あと ${count} 発`, SHOOTER.x + 92, SHOOTER.y + 28, count <= 2 ? COLORS.red : COLORS.text, 15);
    }
}
