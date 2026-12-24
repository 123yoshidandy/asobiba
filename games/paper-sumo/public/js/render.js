/**
 * 土俵と紙の力士の描画（canvas）。絵はすべて図形で描く
 */

import { CENTER, BODY, RING, facing } from './game.js';

export const W = 360;
export const H = 360;

// 力士は色と形と印で見分ける（下は丸まげと「東」、上は角まげと「西」）
const LOOKS = [{ color: '#d0453f', mark: '東' }, { color: '#2f6fc4', mark: '西' }];

function wrestler(ctx, w, seat, angle, sway) {
    const look = LOOKS[seat];
    ctx.save();
    ctx.translate(w.x, w.y);
    ctx.rotate(angle + Math.PI / 2 + sway);
    if (w.down) ctx.scale(1, 0.5);
    ctx.fillStyle = 'rgba(0, 0, 0, .25)';
    ctx.beginPath();
    ctx.ellipse(3, 6, BODY, BODY * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    // 紙を折った体
    ctx.fillStyle = '#fbf6e9';
    ctx.strokeStyle = look.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    for (const [x, y] of [[0, -BODY], [BODY, -BODY * 0.25], [BODY * 0.72, BODY * 0.8], [-BODY * 0.72, BODY * 0.8], [-BODY, -BODY * 0.25]]) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = look.color;
    ctx.fillRect(-BODY * 0.72, BODY * 0.3, BODY * 1.44, 8);
    ctx.fillStyle = '#2b2118';
    if (seat === 0) {
        ctx.beginPath();
        ctx.arc(0, -BODY * 0.78, 7, 0, Math.PI * 2);
        ctx.fill();
    } else ctx.fillRect(-7, -BODY * 0.95, 14, 11);
    ctx.fillStyle = look.color;
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(look.mark, 0, 0);
    ctx.restore();
}

// ゆれの目盛り。大きいと「！」も出る
function gauge(ctx, w, seat) {
    const flip = seat === 1;
    ctx.save();
    ctx.translate(flip ? W - 8 : 8, flip ? 8 : H - 8);
    if (flip) ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(0, 0, 0, .4)';
    ctx.fillRect(0, -14, 104, 14);
    const k = Math.min(1, w.wob);
    ctx.fillStyle = k > 0.7 ? '#ffb020' : '#8fe08f';
    ctx.fillRect(2, -12, 100 * k, 10);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(k > 0.7 ? 'ゆれ！転びそう' : 'ゆれ', 0, -17);
    ctx.restore();
}

export function drawRing(ctx, state, { sway = true } = {}) {
    ctx.fillStyle = '#5a3a24';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#d9b77a';
    ctx.beginPath();
    ctx.arc(CENTER.x, CENTER.y, RING + 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fbf3dc';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(CENTER.x, CENTER.y, state.ring, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 5;
    for (const dy of [-22, 22]) {
        ctx.beginPath();
        ctx.moveTo(CENTER.x - 22, CENTER.y + dy);
        ctx.lineTo(CENTER.x + 22, CENTER.y + dy);
        ctx.stroke();
    }
    state.w.forEach((w, seat) => {
        const swing = sway && !w.down ? Math.sin(state.frame * 0.7 + seat * 2) * w.wob * 0.28 : 0;
        wrestler(ctx, w, seat, facing(state, seat), swing);
        gauge(ctx, w, seat);
    });
    if (state.sub !== 'fight') {
        const winner = state.last?.winner;
        const text = state.sub === 'ready' ? (state.timer > 25 ? `${state.bout} 番目` : 'はっけよい')
            : winner === null ? '取り直し' : `${LOOKS[winner].mark}の勝ち`;
        ctx.font = 'bold 34px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 6;
        ctx.strokeStyle = '#2b2118';
        ctx.strokeText(text, CENTER.x, CENTER.y);
        ctx.fillStyle = '#fff';
        ctx.fillText(text, CENTER.x, CENTER.y);
    }
}
