/**
 * 描画（canvas）。ゲーム画面も、遊び方の図（help-pictures.js）も、タイトルの絵も、同じ部品を使う
 *
 * drawBrick・drawBall・drawPaddle・drawItem  1 つずつの部品（論理の大きさ。1 マス = 1 ピクセル）
 * drawGame(ctx, scene)                       盤全体（背景・ブロック・ボール・パドル・アイテム・文字）を FW × FH で描く
 * sceneOf(game, fx)                          game から scene を作る
 */

import { BALL_R, BH, BW, COLS, FH, FP, FW, ITEM_H, ITEM_W, PAD_H, PAD_Y, SLOW_FRAMES, SUBSTEPS, TOP, WIDE_FRAMES, paddleWidth } from './game.js';
import { LEVELS } from './levels.js';

export const COLORS = {
    bg: '#0b1626',
    bg2: '#14294a',
    grid: 'rgba(160, 200, 255, .05)',
    wall: '#2a3a55',
    text: '#eef4ff',
    muted: '#9fb2d0',
    gold: '#ffc857',
    red: '#ff6b5e',
    ink: '#06101e',
    ball: '#f4fbff'
};

const FONT = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', sans-serif";

// 1 回で壊れるブロックの色（明るい面・影の面）
const TONES = {
    r: ['#ff6f61', '#c93f35'],
    o: ['#ffa94d', '#cc7a1f'],
    y: ['#ffe066', '#c9a523'],
    g: ['#5fd68a', '#2f9a58'],
    b: ['#5aa9ff', '#2f6fc4'],
    p: ['#b988f0', '#7a49b8'],
    2: ['#cfd8e6', '#8392aa'],
    3: ['#ffd36b', '#b8821a'],
    '#': ['#56657f', '#2e3a50']
};

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
}

// 色ごとの小さな印（色だけで区別しないため。ブロックの中央に描く）
const MARKS = {
    r: (ctx, cx, cy) => { ctx.moveTo(cx + 2.2, cy); ctx.arc(cx, cy, 2.2, 0, Math.PI * 2); },
    o: (ctx, cx, cy) => { ctx.moveTo(cx - 5, cy); ctx.lineTo(cx + 5, cy); },
    y: (ctx, cx, cy) => { ctx.moveTo(cx - 4 + 1.6, cy); ctx.arc(cx - 4, cy, 1.6, 0, Math.PI * 2); ctx.moveTo(cx + 4 + 1.6, cy); ctx.arc(cx + 4, cy, 1.6, 0, Math.PI * 2); },
    g: (ctx, cx, cy) => { ctx.moveTo(cx - 4, cy + 3); ctx.lineTo(cx + 4, cy - 3); },
    b: (ctx, cx, cy) => { ctx.moveTo(cx + 3.6, cy); ctx.arc(cx, cy, 3.6, 0, Math.PI * 2); },
    p: (ctx, cx, cy) => { ctx.moveTo(cx, cy - 4); ctx.lineTo(cx + 4, cy); ctx.lineTo(cx, cy + 4); ctx.lineTo(cx - 4, cy); ctx.closePath(); }
};

/**
 * ブロック 1 つ。brick は { ch, hp, max, wall }。flash（0〜1）は、当たった瞬間の白い光り
 * 2 回で壊れるものは斜めのしま、3 回で壊れるものは格子とびょう、壊れない壁は黒っぽい金属にびょう。当たるたびにひびが増える
 */
export function drawBrick(ctx, x, y, w, h, brick, flash = 0) {
    const [light, dark] = TONES[brick.ch] ?? TONES.r;
    const pad = 1;
    ctx.save();
    ctx.translate(x + pad, y + pad);
    const bw = w - pad * 2;
    const bh = h - pad * 2;
    // 面
    const gradient = ctx.createLinearGradient(0, 0, 0, bh);
    gradient.addColorStop(0, light);
    gradient.addColorStop(1, dark);
    ctx.fillStyle = gradient;
    roundRect(ctx, 0, 0, bw, bh, 3);
    ctx.fill();
    ctx.save();
    roundRect(ctx, 0, 0, bw, bh, 3);
    ctx.clip();
    ctx.strokeStyle = 'rgba(0, 0, 0, .28)';
    ctx.lineWidth = 1.4;
    if (brick.wall) {
        // 斜めの線とびょう
        ctx.beginPath();
        for (let i = -bh; i < bw; i += 9) { ctx.moveTo(i, bh); ctx.lineTo(i + bh, 0); }
        ctx.stroke();
    } else if (brick.max === 2) {
        ctx.beginPath();
        for (let i = -bh; i < bw; i += 7) { ctx.moveTo(i, bh); ctx.lineTo(i + bh, 0); }
        ctx.stroke();
    } else if (brick.max === 3) {
        ctx.beginPath();
        for (let i = -bh; i < bw; i += 8) { ctx.moveTo(i, bh); ctx.lineTo(i + bh, 0); ctx.moveTo(i + bh, bh); ctx.lineTo(i, 0); }
        ctx.stroke();
    }
    ctx.restore();
    // 上の光りと下の影
    ctx.strokeStyle = 'rgba(255, 255, 255, .55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(2.5, bh - 2.5);
    ctx.lineTo(2.5, 2.5);
    ctx.lineTo(bw - 2.5, 2.5);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0, 0, 0, .35)';
    ctx.beginPath();
    ctx.moveTo(bw - 1.5, 3);
    ctx.lineTo(bw - 1.5, bh - 1.5);
    ctx.lineTo(3, bh - 1.5);
    ctx.stroke();
    // 印・びょう
    if (brick.wall) {
        ctx.fillStyle = 'rgba(255, 255, 255, .35)';
        for (const px of [5, bw - 5]) { ctx.beginPath(); ctx.arc(px, bh / 2, 1.8, 0, Math.PI * 2); ctx.fill(); }
    } else if (brick.max === 1) {
        ctx.strokeStyle = 'rgba(0, 0, 0, .3)';
        ctx.fillStyle = 'rgba(0, 0, 0, .3)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        (MARKS[brick.ch] ?? MARKS.r)(ctx, bw / 2, bh / 2);
        ctx.stroke();
    } else {
        ctx.fillStyle = 'rgba(0, 0, 0, .35)';
        for (const px of [5, bw - 5]) { ctx.beginPath(); ctx.arc(px, bh / 2, 1.6, 0, Math.PI * 2); ctx.fill(); }
    }
    // ひび（もとの耐久より減っているだけ）
    const lost = brick.max - brick.hp;
    if (!brick.wall && lost > 0) {
        ctx.strokeStyle = 'rgba(20, 10, 0, .75)';
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(bw * 0.3, 0);
        ctx.lineTo(bw * 0.4, bh * 0.45);
        ctx.lineTo(bw * 0.3, bh * 0.7);
        ctx.lineTo(bw * 0.42, bh);
        if (lost > 1) {
            ctx.moveTo(bw * 0.4, bh * 0.45);
            ctx.lineTo(bw * 0.68, bh * 0.35);
            ctx.lineTo(bw * 0.78, 0);
        }
        ctx.stroke();
    }
    if (flash > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${0.65 * flash})`;
        roundRect(ctx, 0, 0, bw, bh, 3);
        ctx.fill();
    }
    ctx.restore();
}

/** ボール 1 つ。(cx, cy) が中心、r が半径。trail は [dx, dy]（進んだ向きの逆。薄い尾を引く） */
export function drawBall(ctx, cx, cy, r = BALL_R, trail = null) {
    ctx.save();
    if (trail) {
        for (let i = 3; i >= 1; i--) {
            ctx.fillStyle = `rgba(190, 225, 255, ${0.12 * (4 - i)})`;
            ctx.beginPath();
            ctx.arc(cx + trail[0] * i, cy + trail[1] * i, r * (1 - i * 0.12), 0, Math.PI * 2);
            ctx.fill();
        }
    }
    const glow = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, r * 2.3);
    glow.addColorStop(0, 'rgba(160, 215, 255, .5)');
    glow.addColorStop(1, 'rgba(160, 215, 255, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 2.3, 0, Math.PI * 2);
    ctx.fill();
    const body = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.55, COLORS.ball);
    body.addColorStop(1, '#8cc4f4');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
}

/** パドル。(cx, y) の cx が真ん中、y が上端。width は幅。long なら、のびている印（両端が光る） */
export function drawPaddle(ctx, cx, y, width, long = false, height = PAD_H) {
    const x = cx - width / 2;
    ctx.save();
    const gradient = ctx.createLinearGradient(0, y, 0, y + height);
    gradient.addColorStop(0, '#e9f6ff');
    gradient.addColorStop(0.5, '#7fc4f0');
    gradient.addColorStop(1, '#3c7fb8');
    ctx.fillStyle = gradient;
    roundRect(ctx, x, y, width, height, height / 2);
    ctx.fill();
    // 両端のキャップ
    ctx.fillStyle = long ? '#ffd36b' : '#ff9f4a';
    for (const [px, sign] of [[x, 1], [x + width, -1]]) {
        ctx.beginPath();
        ctx.arc(px + sign * height / 2, y + height / 2, height / 2 - 1, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, .7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(x + height, y + 2.2);
    ctx.lineTo(x + width - height, y + 2.2);
    ctx.stroke();
    ctx.restore();
}

// アイテムの色と印
const ITEM_LOOK = {
    wide: ['#38b6d9', '#1b6f8c'],
    multi: ['#ff9f43', '#c96a12'],
    slow: ['#a477e8', '#6a3fb0'],
    life: ['#ff6b8b', '#c23559']
};

const ITEM_ICONS = {
    // のびる：左右の矢印
    wide: (ctx) => {
        ctx.moveTo(-7, 0); ctx.lineTo(7, 0);
        ctx.moveTo(-7, 0); ctx.lineTo(-4, -2.6); ctx.moveTo(-7, 0); ctx.lineTo(-4, 2.6);
        ctx.moveTo(7, 0); ctx.lineTo(4, -2.6); ctx.moveTo(7, 0); ctx.lineTo(4, 2.6);
    },
    // 3つ：丸が 3 つ
    multi: (ctx) => {
        for (const [px, py] of [[-5.5, 1.5], [0, -2], [5.5, 1.5]]) { ctx.moveTo(px + 1.9, py); ctx.arc(px, py, 1.9, 0, Math.PI * 2); }
    },
    // おそい：砂時計
    slow: (ctx) => {
        ctx.moveTo(-3.6, -4); ctx.lineTo(3.6, -4); ctx.lineTo(-3.6, 4); ctx.lineTo(3.6, 4); ctx.closePath();
    },
    // ライフ：ハート
    life: (ctx) => {
        ctx.moveTo(0, 4.4);
        ctx.bezierCurveTo(-7, -0.5, -4.2, -5, 0, -2);
        ctx.bezierCurveTo(4.2, -5, 7, -0.5, 0, 4.4);
    }
};

/** アイテム 1 つ。(cx, cy) が中心。kind は 'wide'・'multi'・'slow'・'life' */
export function drawItem(ctx, cx, cy, kind, w = ITEM_W, h = ITEM_H) {
    const [light, dark] = ITEM_LOOK[kind] ?? ITEM_LOOK.wide;
    ctx.save();
    ctx.translate(cx, cy);
    const gradient = ctx.createLinearGradient(0, -h / 2, 0, h / 2);
    gradient.addColorStop(0, light);
    gradient.addColorStop(1, dark);
    ctx.fillStyle = gradient;
    roundRect(ctx, -w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, .65)';
    ctx.lineWidth = 1.2;
    roundRect(ctx, -w / 2 + 0.6, -h / 2 + 0.6, w - 1.2, h - 1.2, h / 2);
    ctx.stroke();
    ctx.strokeStyle = '#ffffff';
    ctx.fillStyle = kind === 'multi' || kind === 'life' ? '#ffffff' : 'rgba(255, 255, 255, .0)';
    ctx.lineWidth = 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ITEM_ICONS[kind]?.(ctx);
    if (kind === 'multi' || kind === 'life') ctx.fill();
    else ctx.stroke();
    ctx.restore();
}

function label(ctx, text, x, y, color = COLORS.gold, size = 13, align = 'center') {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
}
export { label };

// 背景（ゆるい格子と、決まった位置の星）
function drawBackground(ctx) {
    const gradient = ctx.createLinearGradient(0, 0, 0, FH);
    gradient.addColorStop(0, COLORS.bg2);
    gradient.addColorStop(1, COLORS.bg);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, FW, FH);
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= FW; x += BW) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, FH); }
    for (let y = TOP % BH; y <= FH; y += BH) { ctx.moveTo(0, y + 0.5); ctx.lineTo(FW, y + 0.5); }
    ctx.stroke();
    ctx.fillStyle = 'rgba(200, 225, 255, .25)';
    for (let i = 0; i < 28; i++) {
        const x = (i * 97 + 31) % FW;
        const y = (i * 61 + 17) % (FH - 80) + 40;
        ctx.fillRect(x, y, 1.4, 1.4);
    }
}

/**
 * 盤全体を描く（論理の大きさ FW × FH）
 * scene：{ game, fx }。fx：{ flash: [{ col, row, k }], particles: [{ x, y, dx, dy, k, color }], trail: bool, ripple: [{ x, k }] }
 */
export function drawGame(ctx, scene) {
    const { game, fx = {} } = scene;
    drawBackground(ctx);
    // ブロック
    const flash = new Map((fx.flash ?? []).map(f => [f.row * COLS + f.col, f.k]));
    game.board.forEach((row, r) => row.forEach((brick, c) => {
        if (brick) drawBrick(ctx, c * BW, TOP + r * BH, BW, BH, brick, flash.get(r * COLS + c) ?? 0);
    }));
    // 壁（上と左右の縁）
    ctx.strokeStyle = 'rgba(120, 170, 235, .5)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(1, FH);
    ctx.lineTo(1, 1);
    ctx.lineTo(FW - 1, 1);
    ctx.lineTo(FW - 1, FH);
    ctx.stroke();
    // かけら
    for (const p of fx.particles ?? []) {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = Math.max(0, p.k);
        ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
    }
    ctx.globalAlpha = 1;
    // アイテム
    for (const item of game.items) drawItem(ctx, item.x / FP, item.y / FP, item.kind);
    // パドル
    drawPaddle(ctx, game.paddle.x, PAD_Y, paddleWidth(game), game.wide > 0);
    // ボール
    for (const b of game.balls) {
        const trail = fx.trail && !b.stuck ? [-b.vx * SUBSTEPS / FP * 0.9, -b.vy * SUBSTEPS / FP * 0.9] : null;
        drawBall(ctx, b.x / FP, b.y / FP, BALL_R, trail);
    }
    // 効いているアイテム（左下に細い棒）
    let slot = 0;
    for (const [kind, left, total] of [['wide', game.wide, WIDE_FRAMES], ['slow', game.slow, SLOW_FRAMES]]) {
        if (left <= 0) continue;
        const x = 8 + slot * 76;
        drawItem(ctx, x + 14, FH - 14, kind);
        ctx.fillStyle = 'rgba(255, 255, 255, .2)';
        ctx.fillRect(x + 32, FH - 17, 34, 5);
        ctx.fillStyle = kind === 'wide' ? '#38b6d9' : '#a477e8';
        ctx.fillRect(x + 32, FH - 17, 34 * Math.min(1, left / total), 5);
        slot++;
    }
    // 文字
    if (game.phase === 'serve') {
        const level = LEVELS[game.stage - 1];
        label(ctx, `ステージ ${game.stage}`, FW / 2, 330, COLORS.gold, 22);
        if (level) label(ctx, level.name, FW / 2, 358, COLORS.text, 15);
        if (fx.serveHint !== false) label(ctx, 'タップで発射', FW / 2, 392, COLORS.muted, 13);
    } else if (game.phase === 'clear') {
        label(ctx, 'ステージクリア！', FW / 2, 340, COLORS.gold, 24);
    }
}

// 絵が変わらないか（一時停止中か終わったあとで、光り・かけら・揺れが残っていない）
export function isStill({ paused, phase, shake, fx }) {
    return (paused || phase === 'over' || phase === 'won') && !shake && !fx.flash.length && !fx.particles.length;
}

// game から scene を作る
export const sceneOf = (game, fx = {}) => ({ game, fx });

// ステージの小さな絵（ステージの一覧の図に使う）。(x, y) が左上、cell が 1 マスの幅（高さは半分）
export function drawThumbnail(ctx, rows, x, y, cell) {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, .25)';
    ctx.fillRect(x - 2, y - 2, COLS * cell + 4, rows.length * (cell / 2) + 4);
    rows.forEach((text, r) => {
        [...text].forEach((ch, c) => {
            const tone = TONES[ch];
            if (!tone) return;
            ctx.fillStyle = tone[0];
            ctx.fillRect(x + c * cell + 0.5, y + r * (cell / 2) + 0.5, cell - 1, cell / 2 - 1);
        });
    });
    ctx.restore();
}

export { BH, BW, FH, FP, FW, ITEM_H, ITEM_W, PAD_H, PAD_Y, TOP };
