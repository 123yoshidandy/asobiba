/**
 * 対戦の描画：自分の盤（render.js の drawBoard。つぎは 3 つ）の右下に、相手の盤を小さく置く
 * 盤の左の赤い帯は、下から来る列の数（相手の盤にも出す）
 */

import { COLS, HIDDEN, ROWS, cellAlpha } from './game.js';
import { CELL, COLORS, drawBoard, drawPlayfield, geoOf, sceneOf } from './render.js';
import { VERSUS_LEVELS, pendingRows } from './versus.js';

const NEXT_SHOWN = 3;
const MINI_WIDTH = 100;   // 相手の盤の幅（5 マスの 12 列でも同じ幅に収める）
const TOP = CELL + (NEXT_SHOWN * 2.3 + 0.9) * CELL + 6;   // 「つぎ」の欄の下

export function versusGeo(cols = COLS) {
    const base = geoOf(cols);
    return { ...base, W: Math.max(base.W, base.nextX + MINI_WIDTH + 2) };
}

function gauge(ctx, x, bottom, rows, cell, width) {
    if (!rows) return;
    const height = Math.min(rows, ROWS) * cell;
    ctx.fillStyle = COLORS.red;
    ctx.fillRect(x, bottom - height, width, height);
}

export function drawVersus(ctx, match, { flash = [], banner = null } = {}) {
    const [game, rival] = match.players;
    const geo = versusGeo(game.cols);
    ctx.clearRect(0, 0, geo.W, geo.H);
    const scene = sceneOf(game, { flash });
    scene.nextCount = NEXT_SHOWN;
    if (banner) scene.banner = banner;
    drawBoard(ctx, scene);
    gauge(ctx, geo.boardX - 6, geo.boardY + ROWS * CELL, pendingRows(match, 0), CELL, 4);

    const cell = MINI_WIDTH / rival.cols;
    const x = geo.nextX;
    const y = TOP + 18;
    ctx.save();
    ctx.font = '800 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(`CPU ${VERSUS_LEVELS[match.level]}`, x + MINI_WIDTH / 2, TOP + 8);
    ctx.restore();
    drawPlayfield(ctx, {
        x, y, cell, cols: rival.cols, rows: ROWS, top: HIDDEN, board: rival.board, piece: rival.piece,
        alphaAt: rival.invisible ? (bx, by) => cellAlpha(rival, bx, by) : null
    });
    ctx.strokeStyle = 'rgba(255, 255, 255, .22)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x - 0.5, y - 0.5, MINI_WIDTH + 1, ROWS * cell + 1);
    gauge(ctx, x - 5, y + ROWS * cell, pendingRows(match, 1), cell, 3);
}
