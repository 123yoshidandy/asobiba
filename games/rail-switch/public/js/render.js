/**
 * 線路・駅・電車を canvas に描く。駅と電車は、色と形の両方で見分ける
 */

import { WIDTH, HEIGHT, track, pointOn, trainPosition, PREVIEW, createGame } from './game.js';

export const MARKS = [
    { name: 'まる', color: '#d9483b' }, { name: 'さんかく', color: '#2f6fd0' }, { name: 'しかく', color: '#2f8f52' },
    { name: 'ほし', color: '#b06a00' }, { name: 'ひしがた', color: '#8a4bc0' }, { name: 'じゅうじ', color: '#333a44' }
];

export function drawMark(ctx, index, x, y, r, color = MARKS[index].color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    const poly = (points) => points.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](x + px * r, y + py * r));
    if (index === 0) ctx.arc(x, y, r * 0.9, 0, Math.PI * 2);
    else if (index === 1) poly([[0, -1.05], [1, 0.8], [-1, 0.8]]);
    else if (index === 2) ctx.rect(x - r * 0.8, y - r * 0.8, r * 1.6, r * 1.6);
    else if (index === 3) {
        poly(Array.from({ length: 10 }, (_, i) => {
            const a = -Math.PI / 2 + i * Math.PI / 5;
            const q = i % 2 ? 0.48 : 1.15;
            return [Math.cos(a) * q, Math.sin(a) * q];
        }));
    } else if (index === 4) poly([[0, -1.15], [0.85, 0], [0, 1.15], [-0.85, 0]]);
    else poly([[-.35, -1], [.35, -1], [.35, -.35], [1, -.35], [1, .35], [.35, .35], [.35, 1], [-.35, 1], [-.35, .35], [-1, .35], [-1, -.35], [-.35, -.35]]);
    ctx.fill();
}

function path(ctx, points) {
    ctx.beginPath();
    points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
    ctx.stroke();
}

// 分かれ目から、選んでいる線路の先へ向かう矢印
function arrow(ctx, edge) {
    const [ax, ay] = pointOn(edge, 26);
    const [bx, by] = pointOn(edge, 40);
    const a = Math.atan2(by - ay, bx - ax);
    ctx.fillStyle = '#ffd35c';
    ctx.strokeStyle = '#3a2a00';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx + Math.cos(a) * 10, by + Math.sin(a) * 10);
    ctx.lineTo(bx + Math.cos(a + 2.4) * 15, by + Math.sin(a + 2.4) * 15);
    ctx.lineTo(bx + Math.cos(a - 2.4) * 15, by + Math.sin(a - 2.4) * 15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
}

function body(ctx, x, y, mark) {
    ctx.fillStyle = '#fff8e6';
    ctx.strokeStyle = MARKS[mark].color;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x - 13, y - 13, 26, 26, 7);
    else ctx.rect(x - 13, y - 13, 26, 26);
    ctx.fill();
    ctx.stroke();
    drawMark(ctx, mark, x, y, 8.5);
}

export function drawBoard(ctx, state, flash = []) {
    const map = track(state.stage);
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = '#dcebd2';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#8d8a7a';
    ctx.lineWidth = 13;
    map.edges.forEach(e => path(ctx, e.points));
    ctx.strokeStyle = '#efece0';
    ctx.lineWidth = 5;
    map.edges.forEach(e => path(ctx, e.points));
    // 分かれ目：選んでいる線路は太い黄色、選んでいない線路は入口を切る
    map.switches.forEach(node => {
        map.out[node].forEach((index, dir) => {
            const edge = map.edges[index];
            const on = state.switches[node] === dir;
            const points = [edge.points[0], ...[10, 20, 30, 40].map(d => pointOn(edge, d))];
            if (on) {
                ctx.strokeStyle = '#3a2a00';
                ctx.lineWidth = 14;
                path(ctx, points);
                ctx.strokeStyle = '#ffd35c';
                ctx.lineWidth = 10;
                path(ctx, points);
            } else {
                ctx.strokeStyle = '#dcebd2';
                ctx.lineWidth = 16;
                path(ctx, [pointOn(edge, 22), pointOn(edge, 32)]);
            }
        });
    });
    map.switches.forEach(node => {
        const [x, y] = map.nodes[node];
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#3a2a00';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        arrow(ctx, map.edges[map.out[node][state.switches[node]]]);
    });
    map.stations.forEach((node, i) => {
        const [x, y] = map.nodes[node];
        ctx.fillStyle = MARKS[i].color;
        ctx.fillRect(x - 21, y - 14, 42, 36);
        ctx.fillStyle = '#fffaf0';
        ctx.fillRect(x - 17, y - 10, 34, 28);
        drawMark(ctx, i, x, y + 4, 11);
    });
    // 次に出る電車の印と、出るまでの輪
    const next = state.queue[0];
    map.entrances.forEach(node => {
        const [x, y] = map.nodes[node];
        ctx.fillStyle = '#4c5a50';
        ctx.fillRect(x - 17, y - 22, 34, 10);
        if (!next || next.entrance !== node || next.spawn - state.frame > PREVIEW) return;
        body(ctx, x, y, map.stations.indexOf(next.dest));
        ctx.strokeStyle = '#3a2a00';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(x, y, 20, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, (next.spawn - state.frame) / PREVIEW));
        ctx.stroke();
    });
    state.trains.forEach(train => {
        const [x, y] = trainPosition(state, train);
        body(ctx, x, y, map.stations.indexOf(train.dest));
    });
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    flash.forEach(f => {
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#fff';
        ctx.fillStyle = f.color;
        ctx.strokeText(f.text, f.x, f.y);
        ctx.fillText(f.text, f.x, f.y);
    });
}

// タイトルの絵（はじまりの分岐に電車が2台）
export function drawTitle(ctx) {
    const state = createGame({ stage: 2, seed: 5 });
    state.trains = [{ id: 0, dest: 'B', edge: 0, dist: 40 }, { id: 1, dest: 'C', edge: 2, dist: 60 }];
    state.queue = [];
    drawBoard(ctx, state);
}
