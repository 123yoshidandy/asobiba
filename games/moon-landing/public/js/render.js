/**
 * 月面・着陸船・計器の描画（canvas）
 */

import { W, H, STAGES, shipPoint, groundAt, padY, checks, windAt, fuelPercent } from './game.js';

export { W, H };

function text(ctx, value, x, y, size = 14, color = '#f6f8fb', align = 'center') {
    ctx.font = `bold ${size}px sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(0, 0, 0, .7)';
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
}

function poly(ctx, points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fill();
}

function land(ctx, stage) {
    const { ground, pad } = STAGES[stage];
    poly(ctx, [...ground, [W, H], [0, H]], '#80849a');
    ctx.strokeStyle = '#d5d8e4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ground.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    const y = padY(stage);
    ctx.fillStyle = '#4ddc7c';
    ctx.fillRect(pad[0], y - 2, pad[1] - pad[0], 7);
    // 両端の旗（色だけでなく形でも場所が分かる）
    for (const x of pad) {
        ctx.fillStyle = '#f6f8fb';
        ctx.fillRect(x - 1, y - 20, 2, 20);
        poly(ctx, [[x, y - 20], [x + (x === pad[0] ? 11 : -11), y - 16], [x, y - 12]], '#ffd35c');
    }
    text(ctx, 'ここに降りる', (pad[0] + pad[1]) / 2, Math.min(H - 10, y + 18), 12, '#b9ffce');
}

function ship(ctx, state) {
    const at = (x, y) => { const p = shipPoint(state, x, y); return [p.x, p.y]; };
    if (state.input & 4 && state.fuel > 0 && state.phase === 'play') {
        poly(ctx, [at(-4, 6), at(0, 20 + (state.frame % 6)), at(4, 6)], '#ffb03a');
    }
    ctx.strokeStyle = '#f6f8fb';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (const side of [-1, 1]) {
        ctx.moveTo(...at(side * 5, 2));
        ctx.lineTo(...at(side * 9, 11));
    }
    ctx.stroke();
    poly(ctx, [at(0, -11), at(8, -3), at(7, 6), at(-7, 6), at(-8, -3)], '#f6f8fb');
    const eye = shipPoint(state, 0, -2);
    ctx.fillStyle = '#4aa3df';
    ctx.beginPath();
    ctx.arc(eye.x, eye.y, 3, 0, Math.PI * 2);
    ctx.fill();
}

function burst(ctx, x, y) {
    const points = Array.from({ length: 16 }, (_, i) => {
        const r = i % 2 ? 9 : 26;
        const a = i / 16 * Math.PI * 2;
        return [x + Math.cos(a) * r, y + Math.sin(a) * r];
    });
    poly(ctx, points, '#ff8a3a');
}

function gauges(ctx, state) {
    checks(state).forEach((c, i) => {
        const x = 62 + i * 92;
        ctx.fillStyle = 'rgba(0, 0, 0, .45)';
        ctx.fillRect(x - 44, 6, 88, 36);
        text(ctx, `${c.name} ${c.ok ? '○' : '✕'}`, x, 16, 13, c.ok ? '#8ff0ab' : '#ff9c8c');
        text(ctx, `${Math.round(c.value)} / ${c.limit}${c.name === '傾き' ? '°' : ''}`, x, 32, 13);
    });
    const percent = fuelPercent(state);
    ctx.fillStyle = 'rgba(0, 0, 0, .45)';
    ctx.fillRect(18, 48, 180, 12);
    ctx.fillStyle = percent > 25 ? '#ffd35c' : '#ff6b5c';
    ctx.fillRect(18, 48, 180 * percent / 100, 12);
    text(ctx, `燃料 ${percent}%`, 204, 54, 12, '#f6f8fb', 'left');
    const wind = windAt(state);
    text(ctx, STAGES[state.stage].wind ? `風 ${wind > 0 ? '→' : '←'} ${Math.abs(wind).toFixed(0)}` : '風なし', W - 14, 54, 13, '#cfe4ff', 'right');
    text(ctx, `重力 ${STAGES[state.stage].g}`, W - 14, 74, 12, '#cfdbe4', 'right');
}

export function draw(ctx, state) {
    ctx.fillStyle = '#090b1d';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255, 255, 255, .7)';
    for (let i = 0; i < 46; i++) ctx.fillRect((i * 137 + state.stage * 29) % W, (i * 89 + state.stage * 53) % 380, i % 7 ? 1.5 : 2.5, i % 7 ? 1.5 : 2.5);
    land(ctx, state.stage);
    if (state.phase === 'over' && !state.landed) burst(ctx, state.x, Math.min(state.y, groundAt(state.stage, state.x)));
    else ship(ctx, state);
    gauges(ctx, state);
    if (!state.started) text(ctx, 'ボタンを押すと始まります', W / 2, 92, 14);
    if (state.phase === 'over') text(ctx, state.landed ? '着陸成功！' : state.why, W / 2, 130, 26, state.landed ? '#8ff0ab' : '#ff9c8c');
}
