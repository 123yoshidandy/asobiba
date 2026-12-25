/**
 * レーンの描画（canvas 2D。DOM に触れない。ゲームの状態を知らず、渡された場面を描くだけ）
 *
 * 見た目は、少し斜めから見たレーン。奥ほど狭く（taper）、y を縦に並べる簡単な遠近法にしている。
 *   カメラの位置 t（0 ＝ レーン全体、1 ＝ ピンのアップ）で、見える範囲・横の倍率・狭まり方を切り替える
 *   ボールを投げると、ボールを追ってピンへ寄り、止まったら戻る
 * 場面（scene）：
 *   t：カメラの位置、ball：{ x, y, gone }（null なら描かない）、pins：[{ x, y, state, angle }]（10 本。state は physics.js の ABSENT・STAND・LYING・GONE）、
 *   aim：{ path: [[x, y], …], ghost: [[x, y], …] }（狙いの線と、ヒントの線）、shake：{ x, y }（画面の揺れ）
 * 色だけで区別しない：倒れたピンは寝て描き、置かれていないピンの場所は輪で示す
 */

import { LANE_W, LANE_L, GUTTER_W, PIT_Y, BALL_R, KINDS, PIN_LAYOUT, STAND, LYING, ABSENT, NINE_LAYOUT, RED_PIN, layoutOf } from './physics.js';

export const COLORS = {
    bg: '#0e1526',
    wall: '#1b2540',
    wood: '#d9a864',
    woodDark: '#b98343',
    board: 'rgba(120, 70, 20, 0.16)',
    gutter: '#2c2f3c',
    gutterEdge: '#14161e',
    pit: '#090b12',
    foul: '#f4efe1',
    mark: 'rgba(90, 50, 15, 0.55)',
    pin: '#f8f4ea',
    pinEdge: '#5a4a36',
    stripe: '#d63d3d',
    ball: '#2a5bd7',
    ballLight: '#8fb4ff',
    ballDark: '#10286e',
    aim: '#ffd166',
    ghost: '#8ff5c3',
    ink: '#101626'
};

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => { const u = clamp(t, 0, 1); return u * u * (3 - 2 * u); };

// カメラの 2 つの位置（t = 0：レーン全体、t = 1：ピンのアップ）。画面の幅 W・高さ H から決める
function cameraAt(t, W, H) {
    const laneScale = Math.min(0.8 * W, 0.92 * H) / LANE_W;            // レーンの手前の幅が、画面の 8 割ほどになる倍率（px/m）
    const whole = { y0: -0.8, y1: PIT_Y + 0.35, sx: laneScale, narrow: 0.5, top: 0.17 * H, bottom: 1.0 * H, cx: W / 2 };
    const close = { y0: LANE_L - 2.5, y1: PIT_Y + 0.55, sx: Math.min(W / 1.75, H / 1.25), narrow: 0.2, top: 0.1 * H, bottom: 0.99 * H, cx: W / 2 };
    const e = smooth(t);
    const cam = {};
    for (const key of Object.keys(whole)) cam[key] = lerp(whole[key], close[key], e);
    return cam;
}

// 床の点 (x, y) を、画面の点と倍率にする
function projector(cam) {
    return (x, y) => {
        const d = (y - cam.y0) / (cam.y1 - cam.y0);
        const k = cam.sx * (1 - cam.narrow * d);
        return { px: cam.cx + x * k, py: cam.bottom + (cam.top - cam.bottom) * d, k };
    };
}

function polygon(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
}

// y の範囲 [ya, yb] の、x の範囲 [xa, xb] の床の帯
function band(ctx, project, xa, xb, ya, yb) {
    const a = project(xa, ya);
    const b = project(xb, ya);
    const c = project(xb, yb);
    const d = project(xa, yb);
    polygon(ctx, [[a.px, a.py], [b.px, b.py], [c.px, c.py], [d.px, d.py]]);
}

function drawLane(ctx, W, H, project, cam) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, W, H);
    // 奥の壁
    const far = project(0, cam.y1);
    ctx.fillStyle = COLORS.wall;
    ctx.fillRect(0, 0, W, Math.max(0, far.py + 2));
    // ガターと、その外側の床
    const yStart = cam.y0 - 0.6;
    const yEnd = PIT_Y;
    const side = LANE_W / 2 + GUTTER_W;
    band(ctx, project, -side - 3, side + 3, yStart, yEnd);
    ctx.fillStyle = '#171d33';
    ctx.fill();
    for (const sign of [-1, 1]) {
        band(ctx, project, sign * LANE_W / 2, sign * side, yStart, yEnd);
        ctx.fillStyle = COLORS.gutter;
        ctx.fill();
        band(ctx, project, sign * (side - 0.03), sign * side, yStart, yEnd);
        ctx.fillStyle = COLORS.gutterEdge;
        ctx.fill();
    }
    // レーンの板
    band(ctx, project, -LANE_W / 2, LANE_W / 2, yStart, yEnd);
    const g = ctx.createLinearGradient(0, project(0, yStart).py, 0, project(0, yEnd).py);
    g.addColorStop(0, COLORS.wood);
    g.addColorStop(1, COLORS.woodDark);
    ctx.fillStyle = g;
    ctx.fill();
    // 板の目（縦の線）
    ctx.strokeStyle = COLORS.board;
    ctx.lineWidth = 1;
    for (let i = 1; i < 10; i++) {
        const x = -LANE_W / 2 + (LANE_W * i) / 10;
        const a = project(x, yStart);
        const b = project(x, yEnd);
        ctx.beginPath();
        ctx.moveTo(a.px, a.py);
        ctx.lineTo(b.px, b.py);
        ctx.stroke();
    }
    // ファウルライン
    const f0 = project(-LANE_W / 2, 0);
    const f1 = project(LANE_W / 2, 0);
    ctx.strokeStyle = COLORS.foul;
    ctx.lineWidth = Math.max(2, f0.k * 0.012);
    ctx.beginPath();
    ctx.moveTo(f0.px, f0.py);
    ctx.lineTo(f1.px, f1.py);
    ctx.stroke();
    // 目印の三角（7 つ、V の形）
    ctx.fillStyle = COLORS.mark;
    for (let i = 0; i < 7; i++) {
        const x = (i - 3) * LANE_W / 8;
        const y = 4.2 + (3 - Math.abs(i - 3)) * 0.33;
        const p = project(x, y);
        const w = p.k * 0.035;
        const h = Math.max(5, p.k * 0.09);
        polygon(ctx, [[p.px, p.py - h], [p.px - w, p.py + h * 0.3], [p.px + w, p.py + h * 0.3]]);
        ctx.fill();
    }
    // ピット
    band(ctx, project, -side - 3, side + 3, PIT_Y, cam.y1 + 0.5);
    ctx.fillStyle = COLORS.pit;
    ctx.fill();
}

// ピンを置く場所（置かれていないピンの場所は、輪で示す）
function drawSpots(ctx, project, pins) {
    pins.forEach((pin, i) => {
        const spot = (pins.length === NINE_LAYOUT.length ? NINE_LAYOUT : PIN_LAYOUT)[i];
        const p = project(spot.x, spot.y);
        ctx.strokeStyle = 'rgba(60, 35, 10, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(p.px, p.py, p.k * 0.062, p.k * 0.026, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (pin.state === ABSENT) return;
    });
}

// 立っているピン（足元が px, py。k は 1m の幅の画面の長さ）
const PIN_PROFILE = [[0, 0.045], [0.03, 0.055], [0.1, 0.058], [0.17, 0.045], [0.23, 0.028], [0.3, 0.03], [0.35, 0.034], [0.38, 0.026], [0.39, 0]];
function drawStandingPin(ctx, px, py, k, candle, red = false) {
    const v = k * 0.95;
    const profile = candle ? CANDLE_PROFILE : PIN_PROFILE;
    const left = profile.map(([h, w]) => [px - w * k, py - h * v]);
    const right = profile.map(([h, w]) => [px + w * k, py - h * v]).reverse();
    polygon(ctx, [...left, ...right]);
    ctx.fillStyle = red ? COLORS.stripe : COLORS.pin;
    ctx.fill();
    ctx.strokeStyle = COLORS.pinEdge;
    ctx.lineWidth = Math.max(1, k * 0.006);
    ctx.stroke();
    // 首の赤い帯（2 本）。赤いピンは白い帯
    ctx.fillStyle = red ? COLORS.pin : COLORS.stripe;
    for (const [h0, h1] of [[0.2, 0.225], [0.245, 0.265]]) {
        const half = candle ? 0.034 : 0.032;
        ctx.fillRect(px - half * k, py - h1 * v, half * 2 * k, (h1 - h0) * v);
    }
    // 足元の影
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.beginPath();
    ctx.ellipse(px, py, 0.05 * k, 0.018 * k, 0, 0, Math.PI * 2);
    ctx.fill();
}

// 倒れたピン：向き angle（床の上の向き）に寝かせる。奥行きは縮めて描く
function drawLyingPin(ctx, px, py, k, angle, candle, red = false) {
    const along = 0.19 * k;
    const dx = Math.cos(angle) * along;
    const dy = -Math.sin(angle) * along * 0.4;
    const screenAngle = Math.atan2(dy, dx);
    ctx.save();
    ctx.translate(px, py - 0.03 * k);
    ctx.rotate(screenAngle);
    if (candle) ctx.scale(1, 0.72);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
    ctx.beginPath();
    ctx.ellipse(0, 0.03 * k, 0.19 * k, 0.04 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 0, 0.19 * k, 0.05 * k, 0, 0, Math.PI * 2);
    ctx.fillStyle = red ? COLORS.stripe : COLORS.pin;
    ctx.fill();
    ctx.strokeStyle = COLORS.pinEdge;
    ctx.lineWidth = Math.max(1, k * 0.006);
    ctx.stroke();
    ctx.fillStyle = red ? COLORS.pin : COLORS.stripe;
    ctx.fillRect(0.06 * k, -0.05 * k, 0.025 * k, 0.1 * k);
    ctx.fillRect(0.1 * k, -0.045 * k, 0.018 * k, 0.09 * k);
    ctx.restore();
}

function drawBall(ctx, ball, project, radius) {
    const p = project(ball.x, ball.y);
    const r = radius * p.k * 1.05;
    const cy = p.py - r * 0.95;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.3)';
    ctx.beginPath();
    ctx.ellipse(p.px, p.py, r * 0.95, r * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();
    const g = ctx.createRadialGradient(p.px - r * 0.35, cy - r * 0.4, r * 0.1, p.px, cy, r);
    g.addColorStop(0, COLORS.ballLight);
    g.addColorStop(0.35, COLORS.ball);
    g.addColorStop(1, COLORS.ballDark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.px, cy, r, 0, Math.PI * 2);
    ctx.fill();
    // 指の穴（3 つ）
    ctx.fillStyle = 'rgba(8, 14, 40, 0.85)';
    for (const [ox, oy] of [[0.12, -0.35], [0.38, -0.2], [0.22, -0.02]]) {
        ctx.beginPath();
        ctx.arc(p.px + ox * r, cy + oy * r, r * 0.11, 0, Math.PI * 2);
        ctx.fill();
    }
}

// 点の列を、レーンの上の線（点線）として描く
function drawPath(ctx, project, points, color, { width = 3, dash = [8, 6], arrow = true } = {}) {
    if (!points || points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    points.forEach(([x, y], i) => {
        const p = project(x, y);
        if (i) ctx.lineTo(p.px, p.py); else ctx.moveTo(p.px, p.py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    if (arrow) {
        const a = project(...points[points.length - 2]);
        const b = project(...points[points.length - 1]);
        const angle = Math.atan2(b.py - a.py, b.px - a.px);
        const size = Math.max(9, b.k * 0.06);
        ctx.beginPath();
        ctx.moveTo(b.px, b.py);
        ctx.lineTo(b.px - size * Math.cos(angle - 0.5), b.py - size * Math.sin(angle - 0.5));
        ctx.lineTo(b.px - size * Math.cos(angle + 0.5), b.py - size * Math.sin(angle + 0.5));
        ctx.closePath();
        ctx.fill();
    }
    ctx.restore();
}

/**
 * 場面を描く。ctx は、CSS の大きさ（W × H）に合わせて、描画の倍率を掛けてある canvas の文脈
 */
export function drawScene(ctx, W, H, scene) {
    const cam = cameraAt(scene.t ?? 0, W, H);
    const project = projector(cam);
    ctx.save();
    if (scene.shake) ctx.translate(scene.shake.x, scene.shake.y);
    drawLane(ctx, W, H, project, cam);
    const pins = scene.pins ?? [];
    drawSpots(ctx, project, pins);
    if (scene.aim) {
        drawPath(ctx, project, scene.aim.ghost, COLORS.ghost, { width: 3, dash: [3, 7] });
        drawPath(ctx, project, scene.aim.path, COLORS.aim, { width: 3.5, dash: [9, 6] });
    }
    // 奥のものから順に描く（ピンもボールも、y が大きいほど奥）
    const items = pins.flatMap((pin, i) => (pin.state === STAND || pin.state === LYING ? [{ kind: 'pin', y: pin.y, pin, i }] : []));
    if (scene.ball && !scene.ball.gone) items.push({ kind: 'ball', y: scene.ball.y - 0.05, ball: scene.ball });
    items.sort((a, b) => b.y - a.y);
    for (const item of items) {
        if (item.kind === 'ball') {
            drawBall(ctx, item.ball, project, scene.candle ? KINDS.candle.ballR : BALL_R);
        } else {
            const p = project(item.pin.x, item.pin.y);
            const red = pins.length === NINE_LAYOUT.length && item.i === RED_PIN;
            if (item.pin.state === STAND) drawStandingPin(ctx, p.px, p.py, p.k, scene.candle, red);
            else drawLyingPin(ctx, p.px, p.py, p.k, item.pin.angle, scene.candle, red);
        }
    }
    ctx.restore();
}

// 立っているピン（ビット）から、置いたままの 10 本の場面を作る
export function pinsFromMask(mask, wood = [], kind = 'ten') {
    const pins = layoutOf(kind).map((spot, i) => ({ x: spot.x, y: spot.y, state: mask & (1 << i) ? STAND : ABSENT, angle: 0 }));
    for (const [i, x, y, angle] of wood) pins[i] = { x, y, angle, state: LYING };
    return pins;
}

// キャンドルピン：上下が少し細い円柱
const CANDLE_PROFILE = [[0, 0.02], [0.05, 0.027], [0.19, 0.036], [0.33, 0.027], [0.39, 0.018], [0.4, 0]];

// 記録した 1 刻み（physics.js の recordThrow の frames[k]）の、ボールとピン。k が小数なら、前後の刻みの間
export function sceneFromFrames(frames, k) {
    const i = clamp(Math.floor(k), 0, frames.length - 1);
    const j = Math.min(i + 1, frames.length - 1);
    const u = clamp(k - i, 0, 1);
    const a = frames[i];
    const b = frames[j];
    const ball = { x: lerp(a[0], b[0], u), y: lerp(a[1], b[1], u), gone: a[2] === 1 };
    const pins = Array.from({ length: (a.length - 3) / 4 }, (_, n) => {
        const o = 3 + n * 4;
        const state = a[o + 2];
        // 同じ状態のあいだだけ、位置を補う（倒れた瞬間に飛ばない）
        const same = b[o + 2] === state;
        return { x: same ? lerp(a[o], b[o], u) : a[o], y: same ? lerp(a[o + 1], b[o + 1], u) : a[o + 1], state, angle: a[o + 3] };
    });
    return { ball, pins };
}

// カメラ：ボールの y から、狙うカメラの位置（0〜1）。ピンの 3 m ほど手前から寄り始める
export function cameraTarget(ballY) {
    return smooth((ballY - 7) / (LANE_L - 2.2 - 7));
}
