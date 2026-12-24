/**
 * 協力の盤の描画（canvas）。上の段に、1人目のホールド・つぎ・2人目のホールド、下に広い盤
 * だれのブロックかは、色だけでなく番号の丸（1・2。CPU は C）で示す
 */

import { CELLS } from './pieces.js';
import { HIDDEN, ROWS } from './game.js';
import { COOP_COLS, ghostOfCoop, nextOf } from './coop.js';
import { CELL, COLORS, drawMini, drawPlayfield } from './render.js';

const EDGE = 4;
const STRIP = 2.6 * CELL;   // 上の段の高さ
export const COOP_GEO = { W: COOP_COLS * CELL + EDGE * 2, H: STRIP + (ROWS + 1) * CELL + EDGE };

function text(ctx, value, x, y, size, color = COLORS.muted) {
    ctx.save();
    ctx.font = `800 ${size}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
    ctx.restore();
}

// ブロックのいちばん上の左のマスに、番号の丸を付ける
function badge(ctx, piece, label, top) {
    const cells = CELLS[piece.type][piece.rot].map(([x, y]) => [piece.x + x, piece.y + y]).filter(([, y]) => y >= HIDDEN - 1);
    if (!cells.length) return;
    const [x, y] = cells.sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
    const cx = EDGE + (x + 0.5) * CELL;
    const cy = top + (y - (HIDDEN - 1) + 0.5) * CELL;
    ctx.save();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(cx, cy, CELL * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    text(ctx, label, cx, cy + 1, CELL * 0.55, COLORS.ink);
}

export function drawCoop(ctx, game, { flash = [], banner = null } = {}) {
    const width = COOP_COLS * CELL;
    const top = STRIP;
    const labels = ['1', game.coop === 'cpu' ? 'C' : '2'];
    ctx.clearRect(0, 0, COOP_GEO.W, COOP_GEO.H);
    ctx.fillStyle = COLORS.well;
    ctx.fillRect(EDGE, top, width, (ROWS + 1) * CELL);

    game.players.forEach((player, p) => {
        const x = EDGE + (p ? width - CELL * 1.8 : CELL * 1.8);
        text(ctx, `${labels[p]} のホールド`, x, CELL * 0.45, 11);
        if (player.hold) drawMini(ctx, player.hold, x, CELL * 1.6, CELL * 0.55, { alpha: player.holdUsed ? 0.35 : 1 });
    });
    text(ctx, 'つぎ', EDGE + width / 2, CELL * 0.45, 11);
    nextOf(game).forEach((type, i) => drawMini(ctx, type, EDGE + width / 2 + (i - 1) * CELL * 2.6, CELL * 1.6, CELL * (i ? 0.48 : 0.58)));

    const field = { x: EDGE, y: top, cell: CELL, cols: COOP_COLS, rows: ROWS + 1, top: HIDDEN - 1, frame: false };
    drawPlayfield(ctx, { ...field, board: game.board, flash });
    const playing = game.phase === 'play';
    game.players.forEach((player, p) => {
        if (!player.piece) return;
        const ghost = playing ? ghostOfCoop(game, p) : null;
        drawPlayfield(ctx, { ...field, board: [], piece: player.piece, ghost });
        badge(ctx, player.piece, labels[p], top);
    });

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(EDGE - 1, top + CELL - 1, width + 2, ROWS * CELL + 2);
    ctx.strokeStyle = COLORS.edge;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(EDGE, top + CELL - 1);
    ctx.lineTo(EDGE + width, top + CELL - 1);
    ctx.stroke();
    ctx.restore();

    const word = game.phase === 'countdown' ? String(Math.ceil(game.countdown / 60)) : banner;
    if (word) {
        ctx.save();
        ctx.fillStyle = 'rgba(8, 6, 20, .55)';
        ctx.fillRect(EDGE, top + CELL, width, ROWS * CELL);
        ctx.restore();
        text(ctx, word, EDGE + width / 2, top + ROWS * CELL * 0.45, 72, COLORS.gold);
    }
}
