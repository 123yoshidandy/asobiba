/**
 * 描画（canvas）。ゲーム画面も、遊び方の図（help-pictures.js）も、同じ部品を使う
 *
 * drawBoard(ctx, scene)  盤・ホールド・次のブロックを、論理の大きさ W×H（CELL の倍数）で描く
 * drawPlayfield(ctx, …)  盤の一部だけを任意の位置・大きさで描く（遊び方の小さな盤はこれ）
 * sceneOf(game, fx)      game から scene を作る
 */

import { CELLS, INFO, PIECES, SIZE, typeOf } from './pieces.js';
import { COLS, HIDDEN, NEXT_COUNT, ROWS, cellAlpha, ghostOf } from './game.js';

export const CELL = 24;
const SIDE = 3.2 * CELL;        // ホールドと次の欄の幅
const GAP = CELL / 3;
// 盤の幅（列の数）ごとの配置
export const geoOf = (cols = COLS) => ({
    holdX: 0,
    boardX: SIDE + GAP,
    boardY: CELL,               // 上に 1 行ぶんの「出口」の帯
    nextX: SIDE + GAP + cols * CELL + GAP,
    W: SIDE + GAP + cols * CELL + GAP + SIDE,
    H: (ROWS + 1) * CELL
});
export const GEO = geoOf();

export const COLORS = {
    bg: '#100d24',
    well: '#0b0919',
    grid: 'rgba(255, 255, 255, .055)',
    edge: '#ffcf6a',
    text: '#f3f0ff',
    muted: '#a79fc7',
    gold: '#ffd166',
    red: '#ff6b5e',
    ink: '#0b0919'
};

const FONT = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', sans-serif";

// 形ごとの印（色だけで区別しないため）。セルの中に描く
const MARKS = {
    I: (ctx, s) => { ctx.moveTo(-s * .26, 0); ctx.lineTo(s * .26, 0); },
    O: (ctx, s) => { ctx.rect(-s * .2, -s * .2, s * .4, s * .4); },
    T: (ctx, s) => { ctx.moveTo(s * .08, 0); ctx.arc(0, 0, s * .08, 0, Math.PI * 2); },
    S: (ctx, s) => { ctx.moveTo(-s * .22, s * .22); ctx.lineTo(s * .22, -s * .22); },
    Z: (ctx, s) => { ctx.moveTo(-s * .22, -s * .22); ctx.lineTo(s * .22, s * .22); },
    J: (ctx, s) => { ctx.moveTo(-s * .16, -s * .2); ctx.lineTo(-s * .16, s * .2); ctx.moveTo(s * .16, -s * .2); ctx.lineTo(s * .16, s * .2); },
    L: (ctx, s) => { ctx.moveTo(-s * .22, 0); ctx.lineTo(s * .22, 0); ctx.moveTo(0, -s * .22); ctx.lineTo(0, s * .22); },
    G: (ctx, s) => { ctx.moveTo(-s * .24, -s * .02); ctx.lineTo(s * .02, -s * .02); ctx.moveTo(-s * .02, s * .2); ctx.lineTo(s * .24, s * .2); }
};

function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
}

/** 1 マス。type は 'I'〜'L'。ghost なら、枠だけの影 */
export function drawCell(ctx, x, y, size, type, { alpha = 1, ghost = false } = {}) {
    const info = INFO[type];
    if (!info || alpha <= 0) return;
    const pad = Math.max(1, size * 0.06);
    const s = size - pad * 2;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (ghost) {
        ctx.strokeStyle = info.color;
        ctx.globalAlpha = alpha * 0.75;
        ctx.lineWidth = Math.max(1.5, size * 0.08);
        ctx.setLineDash([size * 0.2, size * 0.14]);
        roundRect(ctx, x + pad + 1, y + pad + 1, s - 2, s - 2, size * 0.18);
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.14;
        ctx.fillStyle = info.color;
        ctx.fill();
        ctx.restore();
        return;
    }
    const gradient = ctx.createLinearGradient(x, y, x, y + size);
    gradient.addColorStop(0, info.color);
    gradient.addColorStop(1, info.dark);
    ctx.fillStyle = gradient;
    roundRect(ctx, x + pad, y + pad, s, s, size * 0.2);
    ctx.fill();
    // ふちのつや
    ctx.strokeStyle = 'rgba(255, 255, 255, .45)';
    ctx.lineWidth = Math.max(1, size * 0.05);
    roundRect(ctx, x + pad + 1, y + pad + 1, s - 2, s - 2, size * 0.16);
    ctx.stroke();
    // 形ごとの印
    ctx.translate(x + size / 2, y + size / 2);
    ctx.strokeStyle = 'rgba(10, 8, 28, .55)';
    ctx.lineWidth = Math.max(1.2, size * 0.09);
    ctx.lineCap = 'round';
    ctx.beginPath();
    MARKS[info.mark ?? type](ctx, size);
    ctx.stroke();
    ctx.restore();
}

/**
 * 盤（の一部）を描く
 *   x, y, cell：左上と 1 マスの大きさ。board：行の配列（値は 0〜7）。top：描き始める行（board の添字）。rows・cols：描く行・列の数
 *   piece・ghost：{ type, rot, x, y }（board と同じ座標）。flash：[{ y, k }]（消える行の光り。k は 1→0）
 */
export function drawPlayfield(ctx, { x, y, cell, cols = COLS, rows = ROWS, top = HIDDEN, board, piece = null, ghost = null, flash = [], frame = true, alphaAt = null }) {
    const w = cols * cell;
    const h = rows * cell;
    ctx.save();
    if (frame) {
        ctx.fillStyle = COLORS.well;
        roundRect(ctx, x - 2, y - 2, w + 4, h + 4, 6);
        ctx.fill();
    }
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.strokeStyle = COLORS.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 1; c < cols; c++) { ctx.moveTo(x + c * cell + 0.5, y); ctx.lineTo(x + c * cell + 0.5, y + h); }
    for (let r = 1; r < rows; r++) { ctx.moveTo(x, y + r * cell + 0.5); ctx.lineTo(x + w, y + r * cell + 0.5); }
    ctx.stroke();
    const at = (bx, by) => [x + bx * cell, y + (by - top) * cell];
    for (let by = top; by < top + rows; by++) {
        const row = board[by];
        if (!row) continue;
        for (let bx = 0; bx < cols; bx++) {
            const type = typeOf(row[bx]);
            if (type) drawCell(ctx, ...at(bx, by), cell, type, alphaAt ? { alpha: alphaAt(bx, by) } : undefined);
        }
    }
    if (ghost) for (const [dx, dy] of CELLS[ghost.type][ghost.rot]) {
        if (ghost.y + dy >= top) drawCell(ctx, ...at(ghost.x + dx, ghost.y + dy), cell, ghost.type, { ghost: true });
    }
    if (piece) for (const [dx, dy] of CELLS[piece.type][piece.rot]) {
        if (piece.y + dy >= top) drawCell(ctx, ...at(piece.x + dx, piece.y + dy), cell, piece.type);
    }
    for (const { y: fy, k } of flash) {
        if (fy < top || fy >= top + rows) continue;
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0, Math.min(1, k)) * 0.85})`;
        ctx.fillRect(x, y + (fy - top) * cell, w, cell);
    }
    ctx.restore();
}

// ブロック 1 つを、枠の中央に小さく描く（ホールド・次）
export function drawMini(ctx, type, cx, cy, size, options = {}) {
    const cells = CELLS[type][0];
    const xs = cells.map(([x]) => x);
    const ys = cells.map(([, y]) => y);
    const w = Math.max(...xs) - Math.min(...xs) + 1;
    const h = Math.max(...ys) - Math.min(...ys) + 1;
    const ox = cx - (w * size) / 2 - Math.min(...xs) * size;
    const oy = cy - (h * size) / 2 - Math.min(...ys) * size;
    for (const [x, y] of cells) drawCell(ctx, ox + x * size, oy + y * size, size, type, options);
}

function label(ctx, text, x, y, { size = 12, color = COLORS.muted, align = 'center' } = {}) {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
}

function panel(ctx, x, y, w, h, title) {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, .06)';
    ctx.strokeStyle = 'rgba(255, 255, 255, .14)';
    ctx.lineWidth = 1;
    roundRect(ctx, x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    label(ctx, title, x + w / 2, y + 12, { size: 11 });
}

// 出口の帯（ブロックが出てくる所）
function drawExit(ctx, x, y, w) {
    ctx.save();
    ctx.strokeStyle = COLORS.edge;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(x, y - 1);
    ctx.lineTo(x + w, y - 1);
    ctx.stroke();
    ctx.restore();
}

// 一時停止中と終わったあとで、光りなどが消えていれば、絵は変わらない（描き直さない）
export function isStill({ paused, phase, shake, flash }) {
    return (paused || phase === 'over' || phase === 'done') && !shake && !flash.length;
}

/**
 * scene：{ cols, board, piece, ghost, hold, holdUsed, next, flash, banner, danger, alphaAt }
 *   banner：真ん中に大きく出す文字（はじめの 3・2・1 など）
 */
export function drawBoard(ctx, scene) {
    const cols = scene.cols ?? COLS;
    const geo = geoOf(cols);
    const { holdX, boardX, boardY, nextX } = geo;
    ctx.clearRect(0, 0, geo.W, geo.H);
    ctx.fillStyle = COLORS.well;
    roundRect(ctx, boardX, 0, cols * CELL, geo.H, 4);
    ctx.fill();
    // 出口の帯の中（見えない行のうち、下の 1 行）は、ブロックだけが見える
    drawPlayfield(ctx, {
        x: boardX, y: boardY - CELL, cell: CELL, cols, rows: ROWS + 1, top: HIDDEN - 1, alphaAt: scene.alphaAt,
        board: scene.board, piece: scene.piece, ghost: scene.ghost, flash: scene.flash, frame: false
    });
    // 盤の枠（出口の帯を除いた盤の部分）
    ctx.save();
    ctx.strokeStyle = scene.danger ? COLORS.red : 'rgba(255, 255, 255, .22)';
    ctx.lineWidth = 2;
    roundRect(ctx, boardX - 1, boardY - 1, cols * CELL + 2, ROWS * CELL + 2, 4);
    ctx.stroke();
    ctx.restore();
    drawExit(ctx, boardX, boardY, cols * CELL);
    label(ctx, '出口', boardX + cols * CELL - 4, boardY - CELL / 2, { size: 10, color: COLORS.edge, align: 'right' });

    // ホールド
    panel(ctx, holdX, boardY, SIDE, 3.2 * CELL, 'ホールド');
    if (scene.hold) drawMini(ctx, scene.hold, holdX + SIDE / 2, boardY + 2.05 * CELL, CELL * 0.6, { alpha: scene.holdUsed ? 0.35 : 1 });
    // 次
    const nextCount = scene.nextCount ?? NEXT_COUNT;   // 対戦は、下に相手の盤を置くので少なく出す
    const nextHeight = (nextCount * 2.3 + 0.9) * CELL;
    panel(ctx, nextX, boardY, SIDE, nextHeight, 'つぎ');
    (scene.next ?? []).slice(0, nextCount).forEach((type, i) => {
        const small = cols > COLS ? 0.8 : 1;   // 5 マスは、欄に収まるように小さく
        drawMini(ctx, type, nextX + SIDE / 2, boardY + (1.55 + i * 2.3) * CELL, CELL * (i === 0 ? 0.64 : 0.52) * small);
    });

    if (scene.banner) {
        ctx.save();
        ctx.fillStyle = 'rgba(8, 6, 20, .55)';
        ctx.fillRect(boardX, boardY, cols * CELL, ROWS * CELL);
        ctx.restore();
        label(ctx, scene.banner, boardX + cols * CELL / 2, boardY + ROWS * CELL * 0.42, { size: scene.banner.length > 2 ? 34 : 72, color: COLORS.gold });
    }
}

// game から描く内容を作る。fx：{ flash: [{ y, k }], bannerText }
export function sceneOf(game, fx = {}) {
    const { piece } = game;
    return {
        cols: game.cols,
        board: game.board,
        piece,
        // 見えないブロックでは、影を出さない（影で、下の形が分かってしまうため）
        ghost: game.phase === 'play' && piece && !game.invisible ? ghostOf(game) : null,
        alphaAt: game.invisible ? (x, y) => cellAlpha(game, x, y) : null,
        hold: game.hold,
        holdUsed: game.holdUsed,
        next: game.queue.slice(0, NEXT_COUNT),
        flash: fx.flash ?? [],
        banner: game.phase === 'countdown' ? (Math.ceil(game.countdown / 60) > 0 ? String(Math.ceil(game.countdown / 60)) : '') : null,
        danger: game.board.slice(HIDDEN, HIDDEN + 4).some(row => row.some(Boolean))
    };
}

export { PIECES, SIZE };
