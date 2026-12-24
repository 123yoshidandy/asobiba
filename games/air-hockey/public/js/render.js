/**
 * 台の描画（canvas）。画面と遊び方の図が、同じ部品を使う
 * 台の座標（ユニット。幅600×高さ1000）から画面への変換は、向き（orient）で決まる
 *   up   … 席0が下（ふつう）　　down … 席1が下（台を180度回す）
 *   left0 … 席0のゴールが左（横長の画面）　left1 … 席1のゴールが左
 */

import { FP, W, H, R_PUCK, R_MALLET, GOAL_L, GOAL_R, POST_R, MID_MARGIN, FPS, goalShift } from './table.js';

export const COLORS = {
    bg: '#0d1b2e',
    rim: '#e8f1fb',
    ice: '#cfe9ff',
    ice2: '#a8d4f5',
    line: '#4f8fcf',
    goal: '#ff6f61',
    puck: '#1c2430',
    seat: ['#ff7a59', '#2fa7ff'],
    seatDark: ['#c24a2c', '#1670b8'],
    text: '#17304f'
};

// 向きごとの変換行列 [a, b, c, d, e, f]（画面 x = a*tx + c*ty + e、画面 y = b*tx + d*ty + f）
export function makeView(orient, boxW, boxH, margin = 8) {
    const landscape = orient === 'left0' || orient === 'left1';
    const tw = landscape ? H : W;
    const th = landscape ? W : H;
    const s = Math.max(0.01, Math.min((boxW - margin * 2) / tw, (boxH - margin * 2) / th));
    const ox = (boxW - tw * s) / 2;
    const oy = (boxH - th * s) / 2;
    let m;
    if (orient === 'up') m = [s, 0, 0, s, ox, oy];
    else if (orient === 'down') m = [-s, 0, 0, -s, ox + W * s, oy + H * s];
    else if (orient === 'left0') m = [0, s, -s, 0, ox + H * s, oy];
    else m = [0, -s, s, 0, ox, oy + W * s];
    const [a, b, c, d, e, f] = m;
    const det = a * d - b * c;
    return {
        orient, scale: s, matrix: m, boxW, boxH,
        // 台の座標 → 画面
        toScreen: (tx, ty) => [a * tx + c * ty + e, b * tx + d * ty + f],
        // 画面 → 台の座標
        toTable: (px, py) => [(d * (px - e) - c * (py - f)) / det, (-b * (px - e) + a * (py - f)) / det],
        // 画面の上向きに対する、台の回転（文字を起こすのに使う）
        angle: Math.atan2(b, a)
    };
}

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function drawMallet(ctx, x, y, seat) {
    const r = R_MALLET;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.22)';
    ctx.beginPath(); ctx.arc(x + 5, y + 8, r, 0, Math.PI * 2); ctx.fill();
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, COLORS.seat[seat]); g.addColorStop(1, COLORS.seatDark[seat]);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = COLORS.seatDark[seat]; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, r * 0.58, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = COLORS.seatDark[seat];
    ctx.beginPath(); ctx.arc(x, y, r * 0.22, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
}

function drawPuck(ctx, x, y, speed = 0) {
    ctx.save();
    if (speed > 0.55) {
        ctx.fillStyle = `rgba(160,210,255,${Math.min(0.35, (speed - 0.5) * 0.5)})`;
        ctx.beginPath(); ctx.arc(x, y, R_PUCK * 1.55, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,.28)';
    ctx.beginPath(); ctx.arc(x + 3, y + 5, R_PUCK, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = COLORS.puck;
    ctx.beginPath(); ctx.arc(x, y, R_PUCK, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#8fb6dd'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(x, y, R_PUCK - 6, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
}

// 台そのもの（氷・線・ゴール）
export function drawSurface(ctx, shifts = [0, 0]) {
    const rim = 14;
    ctx.save();
    ctx.fillStyle = COLORS.rim;
    roundRect(ctx, -rim, -rim, W + rim * 2, H + rim * 2, 44);
    ctx.fill();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, COLORS.ice); g.addColorStop(0.5, '#e6f4ff'); g.addColorStop(1, COLORS.ice);
    ctx.fillStyle = g;
    roundRect(ctx, 0, 0, W, H, 34);
    ctx.fill();
    ctx.strokeStyle = COLORS.line; ctx.lineWidth = 6; ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H / 2, 90, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, 0, 160, 0, Math.PI); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, H, 160, Math.PI, Math.PI * 2); ctx.stroke();
    ctx.globalAlpha = 1;
    // ゴールの口
    ctx.fillStyle = '#16314f';
    ctx.fillRect(GOAL_L + shifts[0], -rim, GOAL_R - GOAL_L, rim + 2);
    ctx.fillRect(GOAL_L + shifts[1], H - 2, GOAL_R - GOAL_L, rim + 2);
    ctx.fillStyle = COLORS.goal;
    for (const [end, y] of [0, H].entries()) {
        for (const x of [GOAL_L, GOAL_R]) { ctx.beginPath(); ctx.arc(x + shifts[end], y, POST_R, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
}

// 文字を、画面に対して起こして描く（向きの変換を打ち消す）。flip は向かい合う席のための 180 度
function drawText(ctx, view, text, tx, ty, size, color, flip = false, alpha = 1) {
    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(-view.angle + (flip ? Math.PI : 0));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.font = `800 ${size}px "M PLUS Rounded 1c", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 0);
    ctx.restore();
}

/**
 * 1フレームぶん描く
 * game：ゲームの状態（game.js）。opts: { facing（向かい合う2人用：上の席の文字を逆さにする）, fx（波紋）, labels }
 */
export function drawGame(ctx, view, game, opts = {}) {
    const { facing = false, fx = [], dpr = 1 } = opts;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, view.boxW * dpr, view.boxH * dpr);
    const [a, b, c, d, e, f] = view.matrix;
    ctx.setTransform(a * dpr, b * dpr, c * dpr, d * dpr, e * dpr, f * dpr);
    drawSurface(ctx, [0, 1].map(end => goalShift(game.frame, end, game.options.moving)));
    // 得点（台の上に大きくうすく）。席0は下の半分、席1は上の半分
    const scoreAt = [[W / 2, H * 0.75], [W / 2, H * 0.25]];
    for (const seat of [0, 1]) {
        drawText(ctx, view, String(game.scores[seat]), scoreAt[seat][0], scoreAt[seat][1], 230, COLORS.seat[seat], facing && seat === 1, 0.2);
    }
    // 波紋
    for (const ring of fx) {
        ctx.save();
        ctx.strokeStyle = ring.color; ctx.globalAlpha = Math.max(0, 1 - ring.age / ring.life) * 0.7; ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(ring.x, ring.y, 20 + ring.age * ring.speed, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
    }
    // サーブの置き場（パックが置かれる側の印）
    if (game.phase === 'serve') {
        ctx.save(); ctx.strokeStyle = COLORS.seat[game.serveTo]; ctx.globalAlpha = 0.6; ctx.lineWidth = 5; ctx.setLineDash([12, 10]);
        ctx.beginPath(); ctx.arc(game.puck.x / FP, game.puck.y / FP, R_PUCK + 14, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    game.mallets.forEach((m, seat) => drawMallet(ctx, m.x / FP, m.y / FP, seat));
    if (game.phase !== 'goal' || game.timer > 50) {
        for (const puck of game.puck2 ? [game.puck, game.puck2] : [game.puck]) {
            // 置き直しを待つパックは、薄く見せる
            ctx.globalAlpha = puck.wait > 0 ? 0.35 : 1;
            drawPuck(ctx, puck.x / FP, puck.y / FP, Math.hypot(puck.vx, puck.vy) / FP / 46);
            ctx.globalAlpha = 1;
        }
    }
    // 状態の表示：サーブ前のカウントと得点
    if (game.phase === 'serve' && game.timer > 0) {
        const n = Math.ceil(game.timer / (FPS / 2) / 1);
        const label = game.frame < 100 || game.timer > 30 ? String(Math.min(3, Math.ceil(game.timer / 30))) : '';
        if (n > 0 && label) drawText(ctx, view, label, W / 2, H / 2, 150, '#17304f', false, 0.55);
    }
    if (game.phase === 'goal') {
        const seat = game.lastScorer ?? 0;
        drawText(ctx, view, 'GOAL!', W / 2, H / 2, 120, COLORS.seat[seat], facing && seat === 1, 0.9);
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
}

export const MID_LIMIT = MID_MARGIN;

// 絵が変わらない間（一時停止中・終局後）の目印。同じ目印なら描き直さない。動いている間は null
export function stillKey(game, { held = false, rings = 0, w, h, orient }) {
    if (rings > 0 || (!held && game.phase !== 'over')) return null;
    return `${game.phase}:${game.frame}:${game.scores.join('-')}:${w}x${h}:${orient}`;
}
