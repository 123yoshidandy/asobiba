/**
 * 的・風・照準の描画（canvas）
 */

import { W, H, CENTER } from './game.js';

function disc(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
}

function text(ctx, value, x, y, size = 14, color = '#fff') {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(0, 0, 0, .6)';
    ctx.strokeText(value, x, y);
    ctx.fillText(value, x, y);
}

export function target(ctx, x, y, radius) {
    const colors = ['#f6f8fb', '#f6f8fb', '#20262e', '#20262e', '#3b8fd0', '#3b8fd0', '#d8434e', '#d8434e', '#ffd166', '#ffd166'];
    colors.forEach((c, i) => {
        disc(ctx, x, y, radius * (10 - i) / 10, c);
        ctx.strokeStyle = 'rgba(128, 128, 128, .8)';
        ctx.lineWidth = 1;
        ctx.stroke();
    });
}

// オンラインの席の印（丸・四角・三角・ひし形）
export const SEAT_MARKS = ['○', '□', '△', '◇'];
const SEAT_COLORS = ['#7cf08a', '#ff9ee8', '#8fe8ff', '#ffb066'];

// 矢の印：あなたは丸、CPU は四角（色だけに頼らない）。who が数なら、その席の印
export function mark(ctx, x, y, who) {
    const seat = who === 'you' ? 0 : who === 'cpu' ? 1 : who;
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000';
    ctx.fillStyle = SEAT_COLORS[seat];
    ctx.beginPath();
    if (seat === 0) ctx.arc(x, y, 5, 0, Math.PI * 2);
    else if (seat === 1) ctx.rect(x - 4.5, y - 4.5, 9, 9);
    else {
        const points = seat === 2 ? [[0, -6], [6, 5], [-6, 5]] : [[0, -6.5], [6.5, 0], [0, 6.5], [-6.5, 0]];
        points.forEach(([dx, dy], i) => ctx[i ? 'lineTo' : 'moveTo'](x + dx, y + dy));
        ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();
}

export function windArrow(ctx, wind, x, y) {
    const speed = Math.hypot(wind.x, wind.y);
    text(ctx, `風 ${speed.toFixed(1)} m/s`, x, y + 26, 15);
    if (speed < 0.05) return;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.atan2(wind.y, wind.x));
    const length = 12 + speed * 5;
    ctx.fillStyle = '#fff';
    ctx.fillRect(-length / 2, -3, length - 8, 6);
    ctx.beginPath();
    ctx.moveTo(length / 2 + 4, 0);
    ctx.lineTo(length / 2 - 10, -10);
    ctx.lineTo(length / 2 - 10, 10);
    ctx.fill();
    ctx.restore();
}

// view：{ distance, wind, arrows: [{x,y,who}], sight, guide, flying, note, cancel }
export function drawRange(ctx, view) {
    ctx.fillStyle = '#4f8fb0';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#4c7f45';
    ctx.fillRect(0, 330, W, H - 330);
    const { radius, meters } = view.distance;
    ctx.fillStyle = '#7a5330';
    ctx.fillRect(CENTER.x - radius * 0.5, CENTER.y, 8, radius + 60);
    ctx.fillRect(CENTER.x + radius * 0.5 - 8, CENTER.y, 8, radius + 60);
    target(ctx, CENTER.x, CENTER.y, radius);
    for (const a of view.arrows ?? []) mark(ctx, CENTER.x + a.x, CENTER.y + a.y, a.who);
    if (view.wind) windArrow(ctx, view.wind, W / 2, 24);
    text(ctx, `${meters} m`, 40, 24, 18);
    if (view.guide) {
        const { x, y } = view.guide;
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 5;
        const cross = () => {
            ctx.beginPath();
            ctx.moveTo(x - 7, y - 7);
            ctx.lineTo(x + 7, y + 7);
            ctx.moveTo(x + 7, y - 7);
            ctx.lineTo(x - 7, y + 7);
            ctx.stroke();
        };
        cross();
        ctx.strokeStyle = '#7cf08a';
        ctx.lineWidth = 2;
        cross();
    }
    if (view.sight) {
        const { x, y } = view.sight;
        for (const [color, width] of [['#000', 5], ['#fff', 2]]) {
            ctx.strokeStyle = color;
            ctx.lineWidth = width;
            ctx.beginPath();
            ctx.arc(x, y, 14, 0, Math.PI * 2);
            ctx.moveTo(x - 24, y);
            ctx.lineTo(x - 6, y);
            ctx.moveTo(x + 6, y);
            ctx.lineTo(x + 24, y);
            ctx.moveTo(x, y - 24);
            ctx.lineTo(x, y - 6);
            ctx.moveTo(x, y + 6);
            ctx.lineTo(x, y + 24);
            ctx.stroke();
        }
    }
    if (view.cancel) {
        ctx.fillStyle = 'rgba(0, 0, 0, .45)';
        ctx.fillRect(0, H - 40, W, 40);
        text(ctx, 'ここで放すとやめる', W / 2, H - 20, 14);
    }
    if (view.note) text(ctx, view.note, W / 2, 392, 17);
}
