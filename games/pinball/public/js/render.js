/**
 * 台の描画（canvas。DOM には触れない）
 *
 * drawTable(ctx, scene)：台の全体を描く（座標は table.js の W×H）。ゲーム画面も、遊び方の図も、この部品で描く
 * scene：{ ball: {x, y} | null, flippers: [角度, 角度], targetsDown: [boolean], lanes: [boolean], charge: 0〜1,
 *          table（TABLES の1つ。省くと基本の台）,
 *          flash: { bumpers: [0〜1], slings: [0〜1], targets: [0〜1], lanes: [0〜1] }（光っている強さ。省ける）, multiplier }
 * 色だけで区別しない：バンパーは同心円と「点」の数字、ターゲットは縞（倒れると点線と ×）、
 * レーンは番号（通ると ✓ と塗り）、スリングショットは山形の模様、フリッパーは軸の白い点
 */

import { BALL_R, FLIPPERS, H, LANES, MULT_MAX, PLUNGER, SLINGS, TABLES, W } from './table.js';
import { flipperSegment } from './physics.js';

export const COLORS = {
    bg0: '#0c1a2d',
    bg1: '#17335a',
    lane: '#0a1424',
    wall: '#a9ccef',
    wallEdge: '#37608f',
    accent: '#ffb347',
    gold: '#ffd166',
    red: '#ff6b5e',
    green: '#62d68f',
    ink: '#0c1a2d',
    ball: '#f4f7fb',
    text: '#eef3f9'
};

const FONT = "'Hiragino Sans', 'Noto Sans JP', sans-serif";

function line(ctx, ax, ay, bx, by) {
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
}

function drawBackground(ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, COLORS.bg1);
    grad.addColorStop(1, COLORS.bg0);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    // 台の上の細い格子（動いているかが分かる目印）
    ctx.strokeStyle = 'rgba(255, 255, 255, .05)';
    ctx.lineWidth = 1;
    for (let x = 40; x < W; x += 40) line(ctx, x, 0, x, H);
    for (let y = 40; y < H; y += 40) line(ctx, 0, y, W, y);
    // 打ち出しの通路
    ctx.fillStyle = COLORS.lane;
    ctx.beginPath();
    ctx.moveTo(360, 232);
    ctx.lineTo(392, 206);
    ctx.lineTo(392, 724);
    ctx.lineTo(360, 724);
    ctx.closePath();
    ctx.fill();
}

function drawWalls(ctx, walls) {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const pass of [{ width: 7, color: COLORS.wallEdge }, { width: 3, color: COLORS.wall }]) {
        ctx.strokeStyle = pass.color;
        ctx.lineWidth = pass.width;
        for (const wall of walls) {
            if (wall.side) ctx.setLineDash([6, 5]); // 一方通行の板は点線
            line(ctx, wall.a[0], wall.a[1], wall.b[0], wall.b[1]);
            ctx.setLineDash([]);
        }
    }
}

function drawLanes(ctx, lanes, flash) {
    LANES.forEach((lane, i) => {
        const lit = Boolean(lanes?.[i]);
        const glow = flash?.lanes?.[i] ?? 0;
        const left = lane.x - lane.half;
        const top = lane.y0 - 6;
        ctx.fillStyle = lit ? COLORS.gold : 'rgba(255, 255, 255, .06)';
        ctx.strokeStyle = lit ? COLORS.gold : COLORS.wall;
        ctx.lineWidth = lit ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.roundRect(left, top, lane.half * 2, 44, 8);
        ctx.fill();
        ctx.stroke();
        if (glow > 0) {
            ctx.fillStyle = `rgba(255, 255, 255, ${glow * 0.6})`;
            ctx.fillRect(left, top, lane.half * 2, 44);
        }
        ctx.fillStyle = lit ? COLORS.ink : COLORS.text;
        ctx.font = `800 17px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lit ? '✓' : String(i + 1), lane.x, top + 22);
    });
}

function drawTargets(ctx, targets, down, flash) {
    targets.forEach((target, i) => {
        let [ax, ay] = target.a;
        let [bx] = target.b;
        // 斜め・縦のターゲットは、左端を軸に回して、横向きと同じ絵を描く
        const tilted = target.a[1] !== target.b[1];
        if (tilted) {
            const dx = target.b[0] - ax;
            const dy = target.b[1] - ay;
            ctx.save();
            ctx.translate(ax, ay);
            ctx.rotate(Math.atan2(dy, dx));
            ax = 0;
            ay = 0;
            bx = Math.hypot(dx, dy);
        }
        drawTarget(ctx, ax, ay, bx, down?.[i], flash?.targets?.[i] ?? 0);
        if (tilted) ctx.restore();
    });
}

function drawTarget(ctx, ax, ay, bx, down, glow) {
    if (down) {
        // 倒れたターゲット：点線の枠と ×
        ctx.strokeStyle = COLORS.wall;
        ctx.lineWidth = 1.5;
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(ax, ay - 4, bx - ax, 8);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo((ax + bx) / 2 - 4, ay - 3);
        ctx.lineTo((ax + bx) / 2 + 4, ay + 3);
        ctx.moveTo((ax + bx) / 2 + 4, ay - 3);
        ctx.lineTo((ax + bx) / 2 - 4, ay + 3);
        ctx.stroke();
        return;
    }
    ctx.fillStyle = COLORS.accent;
    ctx.beginPath();
    ctx.roundRect(ax - 1, ay - 5, bx - ax + 2, 10, 4);
    ctx.fill();
    // 縞
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(ax - 1, ay - 5, bx - ax + 2, 10, 4);
    ctx.clip();
    ctx.strokeStyle = 'rgba(12, 26, 45, .55)';
    ctx.lineWidth = 2.5;
    for (let x = ax - 8; x < bx + 8; x += 7) line(ctx, x, ay + 6, x + 8, ay - 6);
    ctx.restore();
    if (glow > 0) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${glow})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(ax - 3, ay - 7, bx - ax + 6, 14);
    }
}

function drawBumpers(ctx, bumpers, flash, reduceMotion) {
    bumpers.forEach((bumper, i) => {
        const glow = flash?.bumpers?.[i] ?? 0;
        const grow = reduceMotion ? 1 : 1 + glow * 0.12; // 動きを減らす設定のときは、大きくならない
        const r = bumper.r * grow;
        ctx.fillStyle = glow > 0.05 ? '#fff3c4' : COLORS.gold;
        ctx.strokeStyle = COLORS.wallEdge;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(bumper.x, bumper.y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(bumper.x, bumper.y, r * 0.7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = COLORS.ink;
        ctx.font = `800 13px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(bumper.points), bumper.x, bumper.y + 0.5);
    });
}

function drawSlings(ctx, flash) {
    SLINGS.forEach((sling, i) => {
        const glow = flash?.slings?.[i] ?? 0;
        const pts = sling.points;
        ctx.beginPath();
        pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.closePath();
        ctx.fillStyle = glow > 0.05 ? '#ffd9d3' : 'rgba(255, 107, 94, .85)';
        ctx.fill();
        ctx.strokeStyle = COLORS.wallEdge;
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.stroke();
        const a = pts[2]; // 弾く辺は、points[2]→points[0]
        const b = pts[0];
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const len = Math.hypot(dx, dy);
        // 三角の内側へ向く法線（重心の側）
        const mx = (a[0] + b[0]) / 2;
        const my = (a[1] + b[1]) / 2;
        const gx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3 - mx;
        const gy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3 - my;
        const sign = (-dy * gx + dx * gy) >= 0 ? 1 : -1;
        const nx = (-dy / len) * sign;
        const ny = (dx / len) * sign;
        // 弾く辺に平行な線を2本（色に頼らず、弾く面だと分かる模様）
        ctx.strokeStyle = COLORS.ink;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        for (const gap of [7, 14]) {
            line(ctx, a[0] + dx * 0.2 + nx * gap, a[1] + dy * 0.2 + ny * gap, a[0] + dx * 0.8 + nx * gap, a[1] + dy * 0.8 + ny * gap);
        }
    });
}

function drawFlippers(ctx, angles) {
    FLIPPERS.forEach((def, i) => {
        const angle = angles?.[i] ?? def.rest;
        const [ax, ay, bx, by] = flipperSegment(def, angle);
        ctx.lineCap = 'round';
        ctx.strokeStyle = COLORS.wallEdge;
        ctx.lineWidth = 15;
        line(ctx, ax, ay, bx, by);
        ctx.strokeStyle = COLORS.accent;
        ctx.lineWidth = 10;
        line(ctx, ax, ay, bx, by);
        ctx.fillStyle = COLORS.ink;
        ctx.beginPath();
        ctx.arc(ax, ay, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = COLORS.text;
        ctx.beginPath();
        ctx.arc(ax, ay, 1.6, 0, Math.PI * 2);
        ctx.fill();
    });
}

function drawPlunger(ctx, charge, ball) {
    const top = PLUNGER.restY + BALL_R + PLUNGER.travel * charge;
    ctx.strokeStyle = COLORS.wall;
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const coils = 6;
    const bottom = PLUNGER.floorY;
    ctx.moveTo(PLUNGER.x, top);
    for (let k = 1; k <= coils; k++) {
        ctx.lineTo(PLUNGER.x + (k % 2 ? -9 : 9), top + ((bottom - top) * (k - 0.5)) / coils);
    }
    ctx.lineTo(PLUNGER.x, bottom);
    ctx.stroke();
    ctx.fillStyle = COLORS.wall;
    ctx.fillRect(PLUNGER.x - 11, top - 3, 22, 4);
    // 引き具合の目盛り（右の壁ぎわ）
    ctx.strokeStyle = 'rgba(255, 255, 255, .35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(388, 600, 3, 110);
    ctx.fillStyle = charge > 0.85 ? COLORS.green : COLORS.gold;
    ctx.fillRect(388, 710 - 110 * charge, 3, 110 * charge);
    void ball;
}

export function drawBall(ctx, x, y) {
    ctx.fillStyle = 'rgba(0, 0, 0, .35)';
    ctx.beginPath();
    ctx.ellipse(x + 2.5, y + 3.5, BALL_R, BALL_R * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    const grad = ctx.createRadialGradient(x - 2.5, y - 3, 1, x, y, BALL_R);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.55, COLORS.ball);
    grad.addColorStop(1, '#8da3bd');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, BALL_R, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#4d6684';
    ctx.lineWidth = 1;
    ctx.stroke();
}

function drawMultiplier(ctx, multiplier) {
    if (!multiplier || multiplier < 2) return;
    ctx.fillStyle = 'rgba(255, 209, 102, .14)';
    ctx.font = `800 120px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`×${Math.min(multiplier, MULT_MAX)}`, 184, 440);
}

export function drawTable(ctx, scene = {}) {
    const table = scene.table ?? TABLES.classic;
    drawBackground(ctx);
    drawMultiplier(ctx, scene.multiplier);
    drawWalls(ctx, table.walls);
    drawLanes(ctx, scene.lanes, scene.flash);
    drawTargets(ctx, table.targets, scene.targetsDown, scene.flash);
    drawSlings(ctx, scene.flash);
    drawBumpers(ctx, table.bumpers, scene.flash, scene.reduceMotion);
    drawPlunger(ctx, scene.charge ?? 0, scene.ball);
    drawFlippers(ctx, scene.flippers);
    if (scene.ball) drawBall(ctx, scene.ball.x, scene.ball.y);
    if (scene.showControls) drawControlLabels(ctx);
}

// フリッパーの下に、どちら側をタップするかの印（台の左右）
function drawControlLabels(ctx) {
    ctx.fillStyle = 'rgba(238, 243, 249, .55)';
    ctx.font = `800 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('◀ 左をタップ', 80, 724);
    ctx.fillText('右をタップ ▶', 288, 724);
}

// 絵が変わらないか（一時停止中か終わったあとで、光りと揺れが残っていない）
export function isStill({ paused, phase, shake, flash }) {
    return (paused || phase === 'over') && !shake && !Object.values(flash).some(list => list.some(v => v > 0));
}

// 画面の状態（game）から、描く内容を作る
export function sceneOf(game, flash, reduceMotion = false) {
    return {
        table: game.world.def,
        ball: game.world.ball,
        flippers: game.world.flippers.map(f => f.angle),
        targetsDown: game.world.targetsDown,
        lanes: game.lanes,
        charge: game.charge,
        multiplier: game.multiplier,
        flash,
        reduceMotion,
        showControls: true
    };
}
