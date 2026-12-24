/**
 * 盤の描画（canvas）。絵はすべて図形で描く
 */

import { W, H, CANNON_Y, LINE, ENEMY, BLOCK } from './game.js';

const ROW_COLORS = ['#ff9db0', '#ffcf6a', '#9fe3ff', '#b6f09c', '#d8c4ff'];

// 敵は段ごとに形を変える（色だけに頼らない）
function enemy(ctx, e, open) {
    const { w, h } = ENEMY;
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.fillStyle = ROW_COLORS[e.r % ROW_COLORS.length];
    ctx.beginPath();
    if (e.r === 0) {
        ctx.moveTo(0, -h / 2);
        ctx.lineTo(w / 2, h / 4);
        ctx.lineTo(-w / 2, h / 4);
    } else if (e.r < 3) {
        ctx.ellipse(0, -1, w / 2, h / 2 - 2, 0, 0, Math.PI * 2);
    } else {
        ctx.rect(-w / 2, -h / 2, w, h - 5);
    }
    ctx.fill();
    // 足は1歩ごとに開いたり閉じたりする
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const side of [-1, 1]) {
        ctx.moveTo(side * 6, 3);
        ctx.lineTo(side * (open ? 11 : 4), h / 2);
    }
    ctx.stroke();
    ctx.fillStyle = '#10142b';
    ctx.fillRect(-6, -3, 3, 4);
    ctx.fillRect(3, -3, 3, 4);
    ctx.restore();
}

export function drawField(ctx, state, { effects = [], blink = true, hint = false } = {}) {
    ctx.fillStyle = '#0b1024';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255, 120, 120, .5)';
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, LINE);
    ctx.lineTo(W, LINE);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#7bd88f';
    for (const [x, y] of state.shields) ctx.fillRect(x, y, BLOCK, BLOCK);
    const open = blink && state.steps % 2 === 1;
    for (const e of state.enemies) enemy(ctx, e, open);
    ctx.fillStyle = '#f6f8fb';
    for (const b of state.bullets) ctx.fillRect(b.x - 2, b.y - 6, 4, 12);
    // 敵の弾はぎざぎざで、自分の弾と形を分ける
    ctx.strokeStyle = '#ff8f6a';
    ctx.lineWidth = 3;
    for (const o of state.bombs) {
        ctx.beginPath();
        ctx.moveTo(o.x - 3, o.y - 8);
        ctx.lineTo(o.x + 3, o.y - 3);
        ctx.lineTo(o.x - 3, o.y + 2);
        ctx.lineTo(o.x + 3, o.y + 7);
        ctx.stroke();
    }
    // 当たらない間は、砲台が点滅して輪が付く
    if (!(blink && state.safe && Math.floor(state.safe / 6) % 2)) {
        ctx.fillStyle = '#ffe0a0';
        ctx.fillRect(state.x - 15, CANNON_Y - 2, 30, 12);
        ctx.fillRect(state.x - 4, CANNON_Y - 12, 8, 12);
    }
    if (state.safe) {
        ctx.strokeStyle = '#9fe3ff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(state.x, CANNON_Y, 20, 0, Math.PI * 2);
        ctx.stroke();
    }
    for (const e of effects) {
        ctx.strokeStyle = `rgba(255, 224, 160, ${1 - e.age / 18})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 4 + e.age, 0, Math.PI * 2);
        ctx.stroke();
    }
    if (state.wait > 0) {
        ctx.fillStyle = '#f6f8fb';
        ctx.font = 'bold 22px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('次の隊列が来る', W / 2, H / 2);
    }
    // 始めのうちは、操作の案内を出す
    if (hint) {
        ctx.fillStyle = '#f6f8fb';
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('左右になぞって動かす。下の「撃つ」で射撃', W / 2, 330);
    }
}
