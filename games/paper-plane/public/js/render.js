/**
 * 空・風の帯・輪・紙飛行機の描画（canvas）。飛行機を左寄りに置いて、横に流す
 */

import { zoneAt, ringAt, RULES, SEGMENT, ZONE_NAMES, scoreOf } from './game.js';

export const W = 360;
export const H = 420;
const SCALE = 9;            // 1m が何 px か
const AT = 76;              // 飛行機の画面の横の位置
const GROUND = 384;
const ZONE_COLORS = { up: 'rgba(255, 190, 90, .3)', down: 'rgba(90, 90, 190, .34)', tail: 'rgba(120, 240, 180, .28)', head: 'rgba(240, 110, 110, .28)' };
const ARROWS = { up: '↑', down: '↓', tail: '→', head: '←' };

function text(ctx, value, x, y, size = 14, color = '#f6f8fb', align = 'center') {
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, .55)';
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
}

export function drawPlane(ctx, x, y, angle, size = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-angle);
    ctx.scale(size, size);
    for (const [color, points] of [['#f6f8fb', [[18, 0], [-14, -8], [-8, 0]]], ['#bcd6ea', [[18, 0], [-8, 0], [-12, 8]]]]) {
        ctx.fillStyle = color;
        ctx.beginPath();
        points.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();
}

// drag：飛ばす前に引いている { power, angle }。still：動きを減らす（雲と矢印を動かさない）
export function draw(ctx, state, drag = null, still = false) {
    const lift = Math.max(0, state.h - 28) * SCALE;
    const sx = (x) => AT + (x - state.x) * SCALE;
    const sy = (h) => GROUND - h * SCALE + lift;
    ctx.fillStyle = '#4a9bd1';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255, 255, 255, .45)';
    for (let i = 0; i < 5; i++) {
        const x = ((i * 97 - (still ? 0 : state.x * 2)) % 460 + 460) % 460 - 50;
        ctx.beginPath();
        ctx.ellipse(x, 60 + (i % 3) * 56 + lift * 0.3, 34, 11, 0, 0, Math.PI * 2);
        ctx.fill();
    }
    // 風の帯（色だけでなく、矢印と名前も）
    const first = Math.floor((state.x - AT / SCALE) / SEGMENT) - 1;
    for (let i = first; i < first + 4; i++) {
        const zone = zoneAt(state, i);
        if (!zone) continue;
        const left = sx(zone.from);
        const width = (zone.to - zone.from) * SCALE;
        ctx.fillStyle = ZONE_COLORS[zone.type];
        ctx.fillRect(left, 0, width, GROUND + lift);
        const move = still ? 0 : (state.frame % 40);
        for (let y = 90; y < GROUND; y += 80) {
            const dy = zone.type === 'up' ? -move : zone.type === 'down' ? move : 0;
            const dx = zone.type === 'tail' ? move / 2 : zone.type === 'head' ? -move / 2 : 0;
            text(ctx, ARROWS[zone.type].repeat(2), left + width / 2 + dx, y + dy, 22, 'rgba(255, 255, 255, .85)');
        }
        text(ctx, ZONE_NAMES[zone.type], left + width / 2, 48, 13);
    }
    ctx.fillStyle = '#4f9a54';
    ctx.fillRect(0, GROUND + lift, W, H);
    const from = Math.floor((state.x - AT / SCALE) / 10) * 10;
    for (let m = Math.max(0, from); m < state.x + 40; m += 10) {
        ctx.fillStyle = 'rgba(255, 255, 255, .8)';
        ctx.fillRect(sx(m), GROUND + lift, 2, 9);
        text(ctx, `${m}m`, sx(m), GROUND + lift + 20, 11);
    }
    const goal = RULES[state.level].goal;
    if (sx(goal) < W + 30 && sx(goal) > -30) {
        ctx.fillStyle = '#f6f8fb';
        ctx.fillRect(sx(goal) - 2, GROUND + lift - 90, 4, 90);
        ctx.fillStyle = '#ffd35c';
        ctx.fillRect(sx(goal) + 2, GROUND + lift - 90, 34, 22);
        text(ctx, '目標', sx(goal) + 19, GROUND + lift - 79, 12);
    }
    for (let i = Math.max(0, state.ring - 1); i < state.ring + 3; i++) {
        const ring = ringAt(state, i);
        const x = sx(ring.x);
        if (x < -20 || x > W + 20) continue;
        ctx.strokeStyle = i < state.ring ? 'rgba(255, 255, 255, .5)' : '#ffd35c';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.ellipse(x, sy(ring.h), 8, ring.r * SCALE, 0, 0, Math.PI * 2);
        ctx.stroke();
    }
    if (state.sub === 'aim') {
        // 飛び出す台
        ctx.fillStyle = '#7a5a3a';
        ctx.fillRect(AT - 30, sy(state.h) + 10, 24, state.h * SCALE - 10);
        const angle = drag ? drag.angle * Math.PI / 180 : 0;
        drawPlane(ctx, AT, sy(state.h), angle, 1.2);
        if (drag) {
            const length = 40 + drag.power * 130;
            ctx.strokeStyle = '#ffd35c';
            ctx.lineWidth = 5;
            ctx.setLineDash([9, 7]);
            ctx.beginPath();
            ctx.moveTo(AT + 24 * Math.cos(angle), sy(state.h) - 24 * Math.sin(angle));
            ctx.lineTo(AT + length * Math.cos(angle), sy(state.h) - length * Math.sin(angle));
            ctx.stroke();
            ctx.setLineDash([]);
            text(ctx, `強さ ${Math.round(drag.power * 100)}%　${drag.angle}°`, W / 2, 110, 16);
        } else text(ctx, '右上へ弾いて放す', W / 2, 110, 16);
    } else drawPlane(ctx, AT, sy(state.h), state.g);
    text(ctx, `${Math.floor(state.x)} m`, 10, 18, 20, '#f6f8fb', 'left');
    text(ctx, `輪 ${state.rings}　${scoreOf(state)} 点`, W - 10, 18, 15, '#ffd35c', 'right');
}
