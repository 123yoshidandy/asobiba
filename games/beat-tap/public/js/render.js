/**
 * レーンと音の描画（Canvas）。色と形の両方で、レーンを見分けられる
 */

import { LANES, JUDGE_LABELS } from './game.js';

export const COLORS = {
    bg: '#14122b', lane: 'rgba(255,255,255,.04)', line: 'rgba(255,255,255,.16)', white: '#f5f3ff', muted: '#aaa5d6', gold: '#ffd166',
    lanes: ['#ff6b8b', '#ffd23f', '#5ce1a0', '#62b6ff'],
    judge: { perfect: '#ffd166', good: '#5ce1a0', ok: '#62b6ff', miss: '#ff6b5e' }
};

export function text(ctx, value, x, y, { size = 14, color = COLORS.white, align = 'center' } = {}) {
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillText(value, x, y);
}

// レーンの形：丸・四角・三角・ひし形
export function drawShape(ctx, lane, x, y, r) {
    ctx.beginPath();
    if (lane === 0) ctx.arc(x, y, r, 0, Math.PI * 2);
    else if (lane === 1) ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
    else if (lane === 2) {
        ctx.moveTo(x, y - r);
        ctx.lineTo(x + r * 1.1, y + r * 0.85);
        ctx.lineTo(x - r * 1.1, y + r * 0.85);
        ctx.closePath();
    } else {
        ctx.moveTo(x, y - r * 1.15);
        ctx.lineTo(x + r * 1.15, y);
        ctx.lineTo(x, y + r * 1.15);
        ctx.lineTo(x - r * 1.15, y);
        ctx.closePath();
    }
}

export function drawNote(ctx, lane, x, y, r) {
    ctx.fillStyle = COLORS.lanes[lane];
    drawShape(ctx, lane, x, y, r);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
}

export const judgeLine = (height) => height - Math.min(96, height * 0.18);

/**
 *   state：game.js の状態（なければ空のレーンだけ）  now：曲の時刻  approach：上から線まで落ちる秒数
 *   pressed：[レーンごとの光りの強さ 0〜1]  flash：{ result, age, delta }  banner：大きな文字  progress：0〜1
 */
export function drawStage(ctx, width, height, { state = null, now = 0, approach = 1.7, pressed = [], flash = null, banner = '', note = '', progress = 0 } = {}) {
    const lane = width / LANES;
    const line = judgeLine(height);
    const r = Math.min(lane * 0.3, 24);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, width, height);
    for (let i = 0; i < LANES; i++) {
        if (i % 2 === 0) {
            ctx.fillStyle = COLORS.lane;
            ctx.fillRect(i * lane, 0, lane, height);
        }
        if (pressed[i] > 0) {
            ctx.globalAlpha = 0.35 * pressed[i];
            ctx.fillStyle = COLORS.lanes[i];
            ctx.fillRect(i * lane, 0, lane, height);
            ctx.globalAlpha = 1;
        }
        ctx.strokeStyle = COLORS.lanes[i];
        ctx.lineWidth = 3;
        drawShape(ctx, i, (i + 0.5) * lane, line, r);
        ctx.stroke();
    }
    ctx.fillStyle = COLORS.line;
    ctx.fillRect(0, line - 1, width, 2);
    if (state) {
        const { chart, judged } = state;
        // 当てた音は消し、はずれた音は薄くして下へ流す
        for (let i = 0; i < chart.length; i++) {
            const wait = chart[i].time - now;
            if (wait > approach) break;
            if (wait < -0.4 || (judged[i] && judged[i] !== 'miss')) continue;
            ctx.globalAlpha = judged[i] === 'miss' ? 0.3 : 1;
            drawNote(ctx, chart[i].lane, (chart[i].lane + 0.5) * lane, line - (wait / approach) * line, r);
        }
        ctx.globalAlpha = 1;
        if (state.combo > 1) {
            text(ctx, String(state.combo), width / 2, height * 0.26, { size: 40, color: COLORS.white });
            text(ctx, 'コンボ', width / 2, height * 0.26 + 30, { size: 13, color: COLORS.muted });
        }
    }
    if (flash && flash.age < 0.5) {
        ctx.globalAlpha = 1 - flash.age * 1.6;
        text(ctx, JUDGE_LABELS[flash.result], width / 2, height * 0.45, { size: 26, color: COLORS.judge[flash.result] });
        if (flash.delta !== undefined && flash.result !== 'perfect') text(ctx, flash.delta < 0 ? 'はやい' : 'おそい', width / 2, height * 0.45 + 24, { size: 14, color: COLORS.muted });
        ctx.globalAlpha = 1;
    }
    ctx.fillStyle = COLORS.gold;
    ctx.fillRect(0, 0, width * Math.max(0, Math.min(1, progress)), 4);
    if (banner) text(ctx, banner, width / 2, height * 0.36, { size: 52, color: COLORS.gold });
    if (note) text(ctx, note, width / 2, height * 0.36 + 46, { size: 14, color: COLORS.muted });
}
