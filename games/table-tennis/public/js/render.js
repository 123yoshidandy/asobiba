/**
 * 台と球の描画（canvas）。手前を広くして奥行きを出す
 */

import { ballAt, arrivalOf, endX, turnSeat, RULES } from './game.js';

export const W = 360;
export const H = 460;

// 台の座標（x：-1〜1、u：0 手前〜1 奥）を盤の座標に直す
export function project(x, u) {
    const y = 388 - u * 320 + u * (u - 1) * 24;
    const half = 156 - 66 * u;
    return { x: W / 2 + x * half, y, k: 1 - 0.4 * u };
}

function racket(ctx, x, u, color, mark, aside = false) {
    const p = project(x, u);
    ctx.save();
    if (aside) ctx.globalAlpha = 0.4;
    ctx.translate(p.x, p.y);
    ctx.scale(p.k, p.k);
    ctx.fillStyle = '#b98a54';
    ctx.fillRect(-5, 14, 10, 22);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, 24, 20, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mark, 0, 1);
    ctx.restore();
}

export function drawTable(ctx, state, { guide = false, foe = 'CPU' } = {}) {
    ctx.fillStyle = '#10283a';
    ctx.fillRect(0, 0, W, H);
    const corner = (x, u) => { const p = project(x, u); ctx.lineTo(p.x, p.y); };
    ctx.beginPath();
    corner(-1, 0); corner(1, 0); corner(1, 1); corner(-1, 1);
    ctx.closePath();
    ctx.fillStyle = '#1d6b52';
    ctx.fill();
    ctx.strokeStyle = '#f6f8fb';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.beginPath();
    const near = project(0, 0);
    const far = project(0, 1);
    ctx.moveTo(near.x, near.y);
    ctx.lineTo(far.x, far.y);
    ctx.stroke();

    // ダブルス：次に打つ人のほかは、台の脇へよけて薄く出す（自分と相棒は手前、相手の2人は奥）
    const turn = state.doubles && state.sub !== 'point' ? turnSeat(state) : null;
    const pair = (seat, u, color, mark) => {
        const aside = turn !== null && turn % 2 === seat % 2 && turn !== seat;
        const side = seat === 0 || seat === 3 ? 1.02 : -1.02;
        racket(ctx, aside ? side : state.racket[seat], u, color, mark, aside);
    };
    if (state.doubles) {
        pair(1, 1.08, '#3b6fd8', foe);
        pair(3, 1.08, '#2a4f9e', foe);
    } else racket(ctx, state.racket[1], 1.08, '#3b6fd8', foe);
    const f = state.flight;
    const ball = f ? ballAt(f) : null;
    const net = () => {
        const a = project(-1.08, 0.5);
        const b = project(1.08, 0.5);
        ctx.fillStyle = 'rgba(246, 248, 251, .45)';
        ctx.fillRect(a.x, a.y - 18, b.x - a.x, 18);
        ctx.fillStyle = '#f6f8fb';
        ctx.fillRect(a.x, a.y - 20, b.x - a.x, 3);
    };
    const drawBall = () => {
        if (!ball) return;
        const p = project(ball.x, ball.u);
        ctx.fillStyle = 'rgba(0, 0, 0, .35)';
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, 8 * p.k, 4 * p.k, 0, 0, Math.PI * 2);
        ctx.fill();
        const y = p.y - ball.h * 60 * p.k;
        ctx.fillStyle = '#ffd35c';
        ctx.beginPath();
        ctx.arc(p.x, y, 8 * p.k, 0, Math.PI * 2);
        ctx.fill();
    };
    if (ball && ball.u > 0.5) { drawBall(); net(); } else { net(); drawBall(); }
    if (state.doubles) {
        pair(2, -0.08, '#c9731f', '相棒');
        pair(0, -0.08, '#d0453f', '自');
    } else racket(ctx, state.racket[0], -0.08, '#d0453f', '自');

    // 打つ合図：球が打てる間は、輪が出る（色だけでなく文字も）
    if (f && f.hitter === 1 && !f.fault && (!state.doubles || turn === 0)) {
        const rest = f.t - arrivalOf(f);
        const window = RULES[state.level].window;
        const p = project(endX(f), -0.06);
        if (guide || rest > -window * 2) {
            const now = Math.abs(rest) <= window;
            ctx.strokeStyle = now ? '#ffe27a' : 'rgba(255, 255, 255, .55)';
            ctx.lineWidth = now ? 4 : 2;
            ctx.setLineDash(now ? [] : [4, 4]);
            ctx.beginPath();
            ctx.arc(p.x, p.y, now ? 30 : 30 + Math.max(0, -rest - window), 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
        }
    }
    ctx.fillStyle = '#f6f8fb';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    if (f && !f.fault) ctx.fillText(Math.abs(f.spin) < 0.35 ? 'ふつうの球' : f.spin > 0 ? '▲ 前回転（やさしく）' : '▼ 下回転（強く）', W / 2, 24);
}
