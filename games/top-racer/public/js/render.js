/**
 * レースの描画（canvas）。自分の車が上を向くように、コースのほうを回して描く
 */

import { courseOf, CAR_RADIUS } from './game.js';
import { TURN } from './trig.js';

export const CAR_COLORS = ['#ffd23f', '#e5484d', '#4c8dff', '#b06bff'];
const VIEW = 66; // 画面の幅に入るコースの長さ

export const radOf = (dir) => dir / TURN * Math.PI * 2;

function path(ctx, line) {
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
}

export function drawRoad(ctx, course) {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    path(ctx, course.line);
    ctx.strokeStyle = '#f2f2f2';
    ctx.lineWidth = course.half * 2 + 2.4;
    ctx.stroke();
    ctx.setLineDash([4, 4]);
    ctx.lineCap = 'butt';
    ctx.strokeStyle = '#d9444a';
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#596068';
    ctx.lineWidth = course.half * 2;
    ctx.stroke();
    ctx.setLineDash([3, 6]);
    ctx.strokeStyle = 'rgba(255, 255, 255, .45)';
    ctx.lineWidth = 0.5;
    ctx.stroke();
    ctx.setLineDash([]);
    // スタートとゴールの線（市松）
    const [x, y] = course.line[0];
    const [tx, ty] = course.tangents[0];
    const cell = course.half / 4;
    for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 2; j++) {
            ctx.fillStyle = (i + j) % 2 ? '#111' : '#fff';
            const u = -course.half + i * cell;
            const v = (j - 1) * cell;
            ctx.beginPath();
            [[u, v], [u + cell, v], [u + cell, v + cell], [u, v + cell]].forEach(([a, b], k) => {
                const px = x - ty * a + tx * b;
                const py = y + tx * a + ty * b;
                if (k) ctx.lineTo(px, py);
                else ctx.moveTo(px, py);
            });
            ctx.fill();
        }
    }
}

export function drawCar(ctx, x, y, angle, color) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const l = CAR_RADIUS * 1.5;
    const w = CAR_RADIUS * 0.85;
    ctx.fillStyle = '#16181c';
    for (const [a, b] of [[-l * 0.7, -w * 1.15], [l * 0.35, -w * 1.15], [-l * 0.7, w * 0.65], [l * 0.35, w * 0.65]]) ctx.fillRect(a, b, l * 0.45, w * 0.5);
    ctx.fillStyle = color;
    ctx.fillRect(-l, -w, l * 2, w * 2);
    ctx.fillStyle = '#1d2b3a';
    ctx.fillRect(l * 0.1, -w * 0.75, l * 0.45, w * 1.5);
    ctx.fillStyle = 'rgba(255, 255, 255, .8)';
    ctx.fillRect(-l * 0.9, -w * 0.18, l * 0.8, w * 0.36);
    ctx.restore();
}

// camera は、画面の上にする向き（ラジアン）
export function drawRace(ctx, width, height, state, camera) {
    const course = courseOf(state.course);
    const me = state.cars[0];
    const scale = width / VIEW;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#3f7d3a';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate(width / 2, height * 0.68);
    ctx.scale(scale, scale);
    ctx.rotate(-camera - Math.PI / 2);
    ctx.translate(-me.x, -me.y);
    // 草の模様（速さが分かるように、地面に固定する）
    const reach = VIEW * (height / width + 0.6);
    ctx.fillStyle = 'rgba(0, 0, 0, .12)';
    const gap = 14;
    for (let gx = Math.floor((me.x - reach) / gap); gx * gap < me.x + reach; gx++) {
        for (let gy = Math.floor((me.y - reach) / gap); gy * gap < me.y + reach; gy++) {
            ctx.fillRect(gx * gap + ((gy & 1) * gap) / 2, gy * gap, 3, 3);
        }
    }
    drawRoad(ctx, course);
    for (let i = state.cars.length - 1; i >= 0; i--) {
        const car = state.cars[i];
        drawCar(ctx, car.x, car.y, radOf(car.dir), CAR_COLORS[i]);
    }
    ctx.restore();
    drawMap(ctx, width, state, course);
}

function drawMap(ctx, width, state, course) {
    const xs = course.line.map(p => p[0]);
    const ys = course.line.map(p => p[1]);
    const minX = Math.min(...xs) - 10;
    const minY = Math.min(...ys) - 10;
    const spanX = Math.max(...xs) + 10 - minX;
    const spanY = Math.max(...ys) + 10 - minY;
    const k = width * 0.26 / Math.max(spanX, spanY);
    ctx.save();
    ctx.translate(8, 8);
    ctx.fillStyle = 'rgba(0, 0, 0, .45)';
    ctx.fillRect(0, 0, spanX * k, spanY * k);
    ctx.scale(k, k);
    ctx.translate(-minX, -minY);
    path(ctx, course.line);
    ctx.strokeStyle = '#cfd4da';
    ctx.lineWidth = 7;
    ctx.stroke();
    for (let i = state.cars.length - 1; i >= 0; i--) {
        ctx.fillStyle = CAR_COLORS[i];
        ctx.beginPath();
        ctx.arc(state.cars[i].x, state.cars[i].y, i ? 7 : 10, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
}
