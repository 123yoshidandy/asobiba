/**
 * 盤の描画（canvas）。色だけでなく、玉の中の模様でも見分けられる
 *   赤：点　青：輪　緑：三角　黄：十字　じゃま玉：灰色の四角
 */

import { COLS, GARBAGE, VISIBLE, SPAWN_X, DROP_FRAMES, OFFSETS, fits, landing, pairAt, index } from './game.js';

export const CELL = 40;
export const GEO = { W: 364, H: 512, X: 8, Y: 26, SIDE: 256 };
export const COLORS = {
    bg: '#0d1b24', field: '#132936', grid: 'rgba(255,255,255,.06)', line: 'rgba(255,255,255,.22)',
    ink: '#0d1b24', text: '#eef8fb', muted: '#8fb3c2', gold: '#ffd166',
    orbs: { 1: '#ef5b6b', 2: '#4c8dff', 3: '#35b977', 4: '#f2b632', 9: '#8d98a3' }
};
const FONT = "'Hiragino Sans', 'Noto Sans JP', sans-serif";

function circle(ctx, x, y, r) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
}

// 玉の中の模様（色覚に頼らずに見分ける）
function mark(ctx, color, cx, cy, s) {
    ctx.fillStyle = 'rgba(255,255,255,.95)';
    ctx.strokeStyle = 'rgba(255,255,255,.95)';
    ctx.lineWidth = s * 0.09;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (color === 1) {
        circle(ctx, cx, cy, s * 0.13);
        ctx.fill();
    } else if (color === 2) {
        circle(ctx, cx, cy, s * 0.18);
        ctx.stroke();
    } else if (color === 3) {
        ctx.moveTo(cx, cy - s * 0.2);
        ctx.lineTo(cx + s * 0.19, cy + s * 0.13);
        ctx.lineTo(cx - s * 0.19, cy + s * 0.13);
        ctx.closePath();
        ctx.stroke();
    } else if (color === 4) {
        ctx.moveTo(cx - s * 0.18, cy);
        ctx.lineTo(cx + s * 0.18, cy);
        ctx.moveTo(cx, cy - s * 0.18);
        ctx.lineTo(cx, cy + s * 0.18);
        ctx.stroke();
    } else if (color === GARBAGE) {
        ctx.fillStyle = 'rgba(13,27,36,.55)';
        ctx.fillRect(cx - s * 0.13, cy - s * 0.13, s * 0.26, s * 0.26);
    }
}

export function drawOrb(ctx, color, cx, cy, size) {
    const r = size * 0.45;
    ctx.save();
    ctx.fillStyle = COLORS.orbs[color];
    circle(ctx, cx, cy, r);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.28)';
    circle(ctx, cx - r * 0.34, cy - r * 0.4, r * 0.24);
    ctx.fill();
    mark(ctx, color, cx, cy, size);
    ctx.restore();
}

function ghostOrb(ctx, color, cx, cy, size) {
    ctx.save();
    ctx.strokeStyle = COLORS.orbs[color];
    ctx.lineWidth = Math.max(2, size * 0.08);
    ctx.setLineDash([size * 0.14, size * 0.1]);
    circle(ctx, cx, cy, size * 0.38);
    ctx.stroke();
    ctx.globalAlpha = 0.5;
    mark(ctx, color, cx, cy, size * 0.8);
    ctx.restore();
}

export function text(ctx, value, x, y, { size = 14, color = COLORS.text, align = 'center' } = {}) {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = COLORS.ink;
    ctx.lineJoin = 'round';
    ctx.strokeText(value, x, y);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
    ctx.restore();
}

/**
 * 盤を 1 つ描く。x・y は左上、rows は見せる行数
 *   board：盤の値　popping：消える途中のマス（blink で点滅）　fell・fall：落ちる途中の見た目（fall は残りの割合 0〜1）
 *   cur：落ちている組 { x, y, rot, a, b }（sub は下への端数）　ghost：落ちる先の [{ x, y, color }]
 */
export function drawField(ctx, { x, y, cell, rows = VISIBLE, board, popping = [], blink = false, fell = {}, fall = 0, cur = null, sub = 0, ghost = [], exit = true }) {
    const w = COLS * cell;
    const h = rows * cell;
    ctx.fillStyle = COLORS.field;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < COLS; c++) { ctx.moveTo(x + c * cell, y); ctx.lineTo(x + c * cell, y + h); }
    for (let r = 1; r < rows; r++) { ctx.moveTo(x, y + r * cell); ctx.lineTo(x + w, y + r * cell); }
    ctx.stroke();
    // 出口（ここがふさがると終わり）
    if (exit && rows === VISIBLE && !board[index(SPAWN_X, VISIBLE - 1)]) {
        const cx = x + (SPAWN_X + 0.5) * cell;
        const cy = y + cell * 0.5;
        ctx.strokeStyle = 'rgba(255,120,120,.55)';
        ctx.lineWidth = cell * 0.08;
        ctx.beginPath();
        ctx.moveTo(cx - cell * 0.18, cy - cell * 0.18);
        ctx.lineTo(cx + cell * 0.18, cy + cell * 0.18);
        ctx.moveTo(cx + cell * 0.18, cy - cell * 0.18);
        ctx.lineTo(cx - cell * 0.18, cy + cell * 0.18);
        ctx.stroke();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    const center = (cx, cy) => [x + (cx + 0.5) * cell, y + (rows - cy - 0.5) * cell];
    const offsetOf = (i) => (fell[i] ? fell[i] * fall : 0);
    for (let cy = 0; cy < rows + 1; cy++) {
        for (let cx = 0; cx < COLS; cx++) {
            const i = index(cx, cy);
            const color = board[i];
            if (!color) continue;
            const up = offsetOf(i);
            const [px, py] = center(cx, cy + up);
            const gone = popping.includes(i);
            // 同じ色のとなりとは、橋でつないで見せる
            if (color !== GARBAGE && !up && cy < VISIBLE) {
                ctx.fillStyle = COLORS.orbs[color];
                if (cx < COLS - 1 && board[i + 1] === color && !offsetOf(i + 1)) ctx.fillRect(px, py - cell * 0.2, cell, cell * 0.4);
                if (cy < VISIBLE - 1 && board[i + COLS] === color && !offsetOf(i + COLS)) ctx.fillRect(px - cell * 0.2, py - cell, cell * 0.4, cell);
            }
            drawOrb(ctx, color, px, py, cell);
            if (gone) {
                ctx.strokeStyle = blink ? '#fff' : COLORS.gold;
                ctx.lineWidth = cell * 0.12;
                circle(ctx, px, py, cell * 0.45);
                ctx.stroke();
                if (blink) {
                    ctx.fillStyle = 'rgba(255,255,255,.55)';
                    ctx.fill();
                }
            }
        }
    }
    for (const g of ghost) if (g.y < rows) ghostOrb(ctx, g.color, ...center(g.x, g.y), cell);
    if (cur) {
        const [dx, dy] = OFFSETS[cur.rot];
        const [ax, ay] = center(cur.x, cur.y - sub);
        const [bx, by] = center(cur.x + dx, cur.y + dy - sub);
        drawOrb(ctx, cur.b, bx, by, cell);
        drawOrb(ctx, cur.a, ax, ay, cell);
        // 軸の玉（回すときの中心）
        ctx.strokeStyle = 'rgba(255,255,255,.85)';
        ctx.lineWidth = 2;
        circle(ctx, ax, ay, cell * 0.47);
        ctx.stroke();
    }
    ctx.restore();
    ctx.strokeStyle = COLORS.line;
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
}

function fieldOf(player, reduce) {
    const falling = player.state === 'drop' && !reduce;
    return {
        board: player.board,
        popping: player.popping,
        blink: !reduce && player.state === 'pop' && player.timer % 10 < 5,
        fell: falling ? player.fell : {},
        fall: falling ? Math.max(0, player.timer / DROP_FRAMES) ** 1.5 : 0
    };
}

// じゃま玉の予告（数を、玉と数字で示す）
function drawWarning(ctx, amount, x, y, size) {
    if (amount <= 0) return;
    drawOrb(ctx, GARBAGE, x + size / 2, y, size);
    text(ctx, `×${amount}`, x + size + 4, y, { size: size * 0.8, color: COLORS.gold, align: 'left' });
}

/** 画面全体（自分の盤・つぎ・相手の盤）を描く。banner は盤の上の大きな文字 */
export function drawBoard(ctx, match, { banner = '', reduce = false, note = '' } = {}) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, GEO.W, GEO.H);
    const me = match.players[0];
    const foe = match.players[1] ?? null;
    const moving = me.state === 'fall' && me.cur;
    drawField(ctx, {
        x: GEO.X, y: GEO.Y, cell: CELL, ...fieldOf(me, reduce),
        cur: moving ? me.cur : null,
        sub: moving && !reduce && fits(me.board, me.cur.x, me.cur.y - 1, me.cur.rot) ? me.fallAcc : 0,
        ghost: moving ? landing(me) : []
    });
    drawWarning(ctx, me.pending + (foe?.outgoing ?? 0), GEO.X, 13, 20);
    if (me.chain > 0 && (me.state === 'pop' || me.state === 'drop')) {
        text(ctx, `${me.chain} 連鎖`, GEO.X + CELL * 3, GEO.Y + CELL * 4, { size: 30, color: COLORS.gold });
    }

    const sx = GEO.SIDE;
    const mid = sx + 50;
    text(ctx, 'つぎ', mid, GEO.Y + 8, { size: 13, color: COLORS.muted });
    if (match.phase !== 'countdown') {
        for (let i = 0; i < 2; i++) {
            const pair = pairAt(match.seed, me.n + i);
            const cell = i === 0 ? 32 : 24;
            const cx = mid - 18 + i * 34;
            const top = GEO.Y + 24 + i * 16;
            drawOrb(ctx, pair.b, cx, top + cell / 2, cell);
            drawOrb(ctx, pair.a, cx, top + cell * 1.5, cell);
        }
    }
    if (foe) {
        const cell = 16;
        const x = mid - cell * 3;
        const y = GEO.H - 8 - cell * VISIBLE;
        text(ctx, 'CPU', mid, y - 34, { size: 13, color: COLORS.muted });
        drawWarning(ctx, foe.pending + me.outgoing, x + 14, y - 14, 16);
        const active = foe.state === 'fall' && foe.cur;
        drawField(ctx, { x, y, cell, ...fieldOf(foe, reduce), cur: active ? foe.cur : null });
        if (foe.chain > 1 && (foe.state === 'pop' || foe.state === 'drop')) text(ctx, `${foe.chain} 連鎖`, mid, y + cell * 4, { size: 16, color: COLORS.gold });
    } else {
        text(ctx, '最大の連鎖', mid, GEO.Y + 180, { size: 12, color: COLORS.muted });
        text(ctx, String(me.maxChain), mid, GEO.Y + 206, { size: 26 });
        text(ctx, '消した玉', mid, GEO.Y + 250, { size: 12, color: COLORS.muted });
        text(ctx, String(me.popped), mid, GEO.Y + 276, { size: 26 });
        if (note) text(ctx, note, mid, GEO.Y + 330, { size: 11, color: COLORS.gold });
    }
    if (banner) text(ctx, banner, GEO.X + CELL * 3, GEO.Y + CELL * 5.5, { size: 60, color: COLORS.gold });
}
