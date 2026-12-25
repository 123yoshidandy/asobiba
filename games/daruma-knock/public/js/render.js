/** 台の絵（Canvas 2D）。ctx と状態だけを受け取る */
import { RULES, leanOf, powerOf, HIT_TICKS, END_TICKS } from './game.js';

export const W = 300;
export const H = 380;
const BLOCK_H = 26;
const BLOCK_W = 96;
const FLOOR = 340;
const CX = 130;
const COLORS = ['#e0574f', '#f0a93a', '#e8d44a', '#5cb36a', '#4a9bd6', '#8c6bc8'];

function daruma(ctx, x, y, fallen) {
    ctx.fillStyle = '#c92f2f';
    ctx.beginPath();
    ctx.ellipse(x, y - 30, 34, 32, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fbe9cf';
    ctx.beginPath();
    ctx.ellipse(x, y - 36, 24, 18, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#221410';
    for (const dx of [-9, 9]) {
        ctx.beginPath();
        ctx.arc(x + dx, y - 39, fallen ? 2 : 4, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.strokeStyle = '#221410';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y - 30, 6, fallen ? Math.PI * 1.15 : 0.15 * Math.PI, fallen ? Math.PI * 1.85 : 0.85 * Math.PI);
    ctx.stroke();
    ctx.fillStyle = '#e9b84a';
    ctx.fillRect(x - 10, y - 12, 20, 5);
}

const color = (i) => COLORS[i % COLORS.length];

export function draw(ctx, state) {
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#2a1a12';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#6b4a2c';
    ctx.fillRect(0, FLOOR, W, H - FLOOR);

    const total = RULES[state.level].blocks;
    const hitting = state.sub === 'hit';
    const gone = hitting && state.last.kind !== 'weak';
    const t = hitting ? 1 - state.wait / HIT_TICKS : 0;
    const falling = state.sub === 'fall' ? 1 - state.wait / END_TICKS : state.phase === 'over' && Math.abs(state.tilt) >= 1 ? 1 : 0;
    const lean = state.sub === 'land' || state.won ? 0 : leanOf(state);
    const left = total - state.next;
    // 抜けた直後は、上の段が落ちてくる
    const drop = gone ? Math.max(0, 1 - t * 3) * BLOCK_H : 0;
    const height = left * BLOCK_H;

    ctx.save();
    ctx.translate(CX, FLOOR);
    ctx.rotate(lean * 0.13 + falling * (state.tilt < 0 ? -1 : 1) * 1.2);
    for (let i = state.next; i < total; i++) {
        const k = i - state.next;
        const y = -(k + 1) * BLOCK_H - drop;
        ctx.fillStyle = color(i);
        ctx.fillRect(-BLOCK_W / 2, y, BLOCK_W, BLOCK_H - 2);
        ctx.strokeStyle = 'rgba(0,0,0,.35)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-BLOCK_W / 2, y, BLOCK_W, BLOCK_H - 2);
    }
    daruma(ctx, 0, -height - drop, falling > 0);
    ctx.restore();

    // 抜けて飛ぶ段
    if (gone) {
        ctx.fillStyle = color(state.next - 1);
        ctx.fillRect(CX - BLOCK_W / 2 - t * 260, FLOOR - BLOCK_H + t * 10, BLOCK_W, BLOCK_H - 2);
    }
    // 槌：ためるほど後ろに引く
    const power = powerOf(state);
    const swing = hitting ? (t < 0.3 ? 1 : 0) : 0;
    const hx = CX + BLOCK_W / 2 + 14 + (swing ? -6 : power * 40);
    ctx.strokeStyle = '#caa06a';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(hx + 10, FLOOR - BLOCK_H / 2);
    ctx.lineTo(hx + 50, FLOOR - BLOCK_H / 2 - 30);
    ctx.stroke();
    ctx.fillStyle = '#8a5a32';
    ctx.fillRect(hx - 6, FLOOR - BLOCK_H - 4, 24, BLOCK_H + 8);

    // 強さのめもり：明るい帯が、いちばん下の段の「ちょうど」
    const gx = W - 34;
    const top = 40;
    const gh = 200;
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(gx, top, 18, gh);
    if (state.next < total) {
        const need = state.blocks[state.next];
        const half = RULES[state.level].window;
        const y0 = top + gh * (1 - Math.min(1, need + half));
        const y1 = top + gh * (1 - Math.max(0, need - half));
        ctx.fillStyle = 'rgba(255, 226, 130, .75)';
        ctx.fillRect(gx, y0, 18, y1 - y0);
    }
    const mark = state.held ? power : hitting ? state.last.power : null;
    if (mark !== null) {
        ctx.fillStyle = '#fff';
        ctx.fillRect(gx - 7, top + gh * (1 - mark) - 2, 32, 4);
    }
    ctx.fillStyle = '#f6e7cf';
    ctx.font = '800 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('強さ', gx + 9, top - 8);

    // 傾きのめもり
    ctx.fillStyle = 'rgba(0,0,0,.45)';
    ctx.fillRect(40, 356, 180, 10);
    ctx.fillStyle = 'rgba(130, 220, 140, .7)';
    ctx.fillRect(130 - 0.15 * 90, 356, 0.3 * 90, 10);
    ctx.fillStyle = Math.abs(lean) > 0.75 ? '#ff6b5c' : '#fff';
    ctx.fillRect(130 + Math.max(-1, Math.min(1, lean)) * 90 - 3, 352, 6, 18);
    ctx.fillStyle = '#f6e7cf';
    ctx.fillText('傾き', 256, 366);
}
