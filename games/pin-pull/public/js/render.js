/**
 * 部屋・管・ピン・器を canvas に描く
 */

import { boardOf, pinsOf, exitOf } from './game.js';

export const W = 100;
const ROW = 30;
const TOP = 4;
const ROOM = { w: 24, h: 18 };
const COLORS = ['#ff6b6b', '#4dabf7', '#69db7c'];

export const heightOf = (board) => TOP + board.rows * ROW + 24;
const colX = (c) => 18 + c * 32;
const rowY = (r) => TOP + r * ROW;

// 管の行き先の点（部屋の上、または器の上）
function entry(board, t) {
    if (t < 0) return [colX(-t - 1), rowY(board.rows) + 4];
    return [colX(board.nodes[t].c), rowY(board.nodes[t].r) + 2];
}

// 押せる場所：底のピンは右の輪、切りかえピンは左の輪
export function pinPoints(board) {
    return pinsOf(board).map((pin) => {
        const node = board.nodes[pin.node];
        const x = colX(node.c);
        const y = rowY(node.r);
        return pin.type === 'gate' ? { x: x + ROOM.w / 2 + 1, y: y + ROOM.h + 0.5 } : { x: x - ROOM.w / 2 - 1.5, y: y + 8 };
    });
}

export function drawBall(ctx, x, y, color, r = 2.6) {
    ctx.fillStyle = COLORS[color];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    // 色が分からなくても見分けられる印
    ctx.strokeStyle = '#1d1230';
    ctx.lineWidth = r * 0.25;
    ctx.beginPath();
    if (color === 1) ctx.arc(x, y, r * 0.45, 0, Math.PI * 2);
    if (color === 2) {
        ctx.moveTo(x - r * 0.55, y);
        ctx.lineTo(x + r * 0.55, y);
        ctx.moveTo(x, y - r * 0.55);
        ctx.lineTo(x, y + r * 0.55);
    }
    ctx.stroke();
}

function pile(ctx, x, bottom, balls) {
    balls.forEach((color, i) => drawBall(ctx, x - 7.8 + (i % 4) * 5.2, bottom - 3 - Math.floor(i / 4) * 5, color));
}

function line(ctx, points, color, width, dash = []) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash);
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.setLineDash([]);
}

const pipe = (board, node, t) => {
    const x = colX(node.c);
    const [tx, ty] = entry(board, t);
    return [[x, rowY(node.r) + ROOM.h], [x, rowY(node.r) + ROOM.h + 3], [tx, ty - 5], [tx, ty]];
};

/**
 * anim：動いている途中の玉 { path, color, count, t }（t は区間ごとに 0→1、合わせて path.length - 1 まで）
 * hint：光らせるピンの番号
 */
export function draw(ctx, state, anim = null, hint = null) {
    const board = boardOf(state);
    const H = heightOf(board);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#261944';
    ctx.fillRect(0, 0, W, H);
    board.nodes.forEach((node, i) => {
        const now = exitOf(board, state, i);
        if (node.alt !== undefined) {
            line(ctx, pipe(board, node, now === node.alt ? node.out : node.alt), 'rgba(185, 167, 222, .45)', 1, [1.5, 2]);
        }
        line(ctx, pipe(board, node, now), '#b9a7de', 2.4);
    });
    // 動いている玉は、行き先からは抜いて描く
    const end = anim ? anim.path[anim.path.length - 1] : null;
    const shown = (list, id) => (id === end ? list.slice(0, list.length - anim.count) : list);
    board.cups.forEach((color, c) => {
        const x = colX(c);
        const y = rowY(board.rows) + 4;
        ctx.fillStyle = color < 0 ? '#05030a' : COLORS[color];
        ctx.globalAlpha = color < 0 ? 1 : 0.3;
        ctx.fillRect(x - 12, y, 24, 17);
        ctx.globalAlpha = 1;
        line(ctx, [[x - 12, y], [x - 12, y + 17], [x + 12, y + 17], [x + 12, y]], color < 0 ? '#6d5a94' : COLORS[color], 1.6);
        if (color < 0) {
            line(ctx, [[x - 4, y + 5], [x + 4, y + 13]], '#8d7ab4', 1.4);
            line(ctx, [[x + 4, y + 5], [x - 4, y + 13]], '#8d7ab4', 1.4);
        } else if (!state.cups[c].length) {
            ctx.globalAlpha = 0.55;
            drawBall(ctx, x, y + 9, color, 5);
            ctx.globalAlpha = 1;
        }
        pile(ctx, x, y + 17, shown(state.cups[c], -(c + 1)));
    });
    const pins = pinsOf(board);
    const points = pinPoints(board);
    board.nodes.forEach((node, i) => {
        const x = colX(node.c);
        const y = rowY(node.r);
        const bad = state.failed === 'mix' && new Set(state.rooms[i]).size > 1 && !anim;
        ctx.fillStyle = bad ? '#7a2230' : '#3c2b62';
        ctx.fillRect(x - ROOM.w / 2, y, ROOM.w, ROOM.h);
        line(ctx, [[x - ROOM.w / 2, y], [x - ROOM.w / 2, y + ROOM.h], [x + ROOM.w / 2, y + ROOM.h], [x + ROOM.w / 2, y]], '#8d7ab4', 1);
        pile(ctx, x, y + ROOM.h - 0.5, shown(state.rooms[i], i));
    });
    pins.forEach((pin, i) => {
        const { x, y } = points[i];
        const node = board.nodes[pin.node];
        const pulled = state.pulled[i];
        const color = pulled ? 'rgba(255, 207, 92, .22)' : pin.type === 'gate' ? '#ffcf5c' : '#7ee8d0';
        if (i === hint) {
            ctx.fillStyle = 'rgba(255, 255, 255, .45)';
            ctx.beginPath();
            ctx.arc(x, y, 7, 0, Math.PI * 2);
            ctx.fill();
        }
        if (pin.type === 'gate' && !pulled) line(ctx, [[colX(node.c) - ROOM.w / 2 - 1, y], [x - 3, y]], color, 2.4);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(x, y, 3.4, 0, Math.PI * 2);
        ctx.stroke();
        if (pin.type === 'turn') {
            const toRight = entry(board, node.alt)[0] > entry(board, node.out)[0];
            const s = toRight ? 1 : -1;
            line(ctx, [[x - 1.6 * s, y], [x + 1.6 * s, y], [x + 0.2 * s, y - 1.4]], color, 1);
            line(ctx, [[x + 1.6 * s, y], [x + 0.2 * s, y + 1.4]], color, 1);
        }
    });
    if (anim) {
        const i = Math.min(anim.path.length - 2, Math.floor(anim.t));
        const u = Math.min(1, anim.t - i);
        const points2 = pipe(board, board.nodes[anim.path[i]], anim.path[i + 1]);
        const seg = Math.min(2, Math.floor(u * 3));
        const v = u * 3 - seg;
        const [a, b] = [points2[seg], points2[seg + 1]];
        for (let k = 0; k < anim.count; k++) {
            drawBall(ctx, a[0] + (b[0] - a[0]) * v + ((k % 2) * 3 - 1.5), a[1] + (b[1] - a[1]) * v - Math.floor(k / 2) * 3, anim.color);
        }
    }
    if (state.failed && !anim) {
        ctx.font = 'bold 14px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#a32036';
        ctx.lineWidth = 3;
        ctx.strokeText('失敗', W / 2, H / 2);
        ctx.fillText('失敗', W / 2, H / 2);
    }
}
