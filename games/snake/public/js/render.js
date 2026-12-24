/**
 * 描画（canvas）。ゲーム画面も、遊び方の図（help-pictures.js）・タイトルの絵も、同じ部品を使う
 *
 * drawField(ctx, opts)   盤（草原・岩・エサ・ヘビ）を、任意の位置・マスの大きさで描く
 * drawBoard(ctx, scene)  ゲーム画面の盤全体を、論理の大きさ W×H で描く
 * drawFood(ctx, …)       エサ 1 つ（apple・gold・shrink）
 * sceneOf(game, fx)      game から scene を作る
 *
 * 絵はすべて canvas の線と塗りで描く（画像は使わない）。エサは色のほかに、形と印も違う
 *   apple：葉つきの赤い実　gold：金のとげの星に、まわりの残り時間の輪　shrink：青紫のしずく形に「−」の印
 */

import { COLS, ROWS, DIRS, GOLD_FRAMES, SHRINK_FRAMES } from './game.js';

export const CELL = 24;
export const GEO = { W: COLS * CELL, H: ROWS * CELL };

export const COLORS = {
    bg: '#0b1a16',
    tileA: '#143025',
    tileB: '#12291f',
    grass: 'rgba(120, 214, 140, .22)',
    wall: '#7bdc8c',
    text: '#eefbe9',
    muted: '#9fbfaa',
    gold: '#ffd24d',
    red: '#ff6b5e',
    ink: '#06100d',
    snakeHead: '#8be86f',
    snakeTail: '#2f9a64',
    snakeEdge: '#0e3d2a',
    belly: '#f2f0a0'
};

const FONT = "'Hiragino Sans', 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', 'Yu Gothic', sans-serif";

// 場所ごとに決まる、見た目の揺らぎ用の値（0〜1。乱数ではなく、場所から決める）
const hash = (x, y, k = 0) => {
    let h = (x * 374761393 + y * 668265263 + k * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const mix = (a, b, t) => {
    const pa = [1, 3, 5].map(i => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map(i => parseInt(b.slice(i, i + 2), 16));
    return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(',')})`;
};

// ---------- 草原・壁 ----------

function drawGround(ctx, cols, rows, warp) {
    const U = CELL;
    for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
            ctx.fillStyle = (x + y) % 2 ? COLORS.tileA : COLORS.tileB;
            ctx.fillRect(x * U, y * U, U, U);
            // ところどころに草の葉
            if (hash(x, y, 1) < 0.28) {
                const gx = (x + 0.2 + hash(x, y, 2) * 0.6) * U;
                const gy = (y + 0.55 + hash(x, y, 3) * 0.3) * U;
                ctx.strokeStyle = COLORS.grass;
                ctx.lineWidth = 1.4;
                ctx.lineCap = 'round';
                ctx.beginPath();
                ctx.moveTo(gx - 3, gy + 2);
                ctx.lineTo(gx - 4, gy - 3);
                ctx.moveTo(gx, gy + 2);
                ctx.lineTo(gx, gy - 5);
                ctx.moveTo(gx + 3, gy + 2);
                ctx.lineTo(gx + 4.5, gy - 3);
                ctx.stroke();
            }
        }
    }
    // 外のふち：壁は実線、ワープは点線（反対側へ出られる）
    ctx.save();
    ctx.strokeStyle = COLORS.wall;
    ctx.lineWidth = 3;
    if (warp) {
        ctx.globalAlpha = 0.7;
        ctx.setLineDash([6, 6]);
    }
    ctx.strokeRect(1.5, 1.5, cols * U - 3, rows * U - 3);
    ctx.restore();
}

// ---------- 岩 ----------

function drawRock(ctx, x, y) {
    const U = CELL;
    const cx = (x + 0.5) * U;
    const cy = (y + 0.5) * U;
    const n = 7;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + hash(x, y, 4) * 0.8;
        const r = U * (0.38 + hash(x, y, 5 + i) * 0.1);
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r * 0.9;
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
    }
    ctx.closePath();
    const g = ctx.createLinearGradient(0, -U * 0.4, 0, U * 0.4);
    g.addColorStop(0, '#b9bec6');
    g.addColorStop(1, '#6d7480');
    ctx.fillStyle = g;
    ctx.strokeStyle = '#2f343c';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();
    // 割れ目とつや
    ctx.strokeStyle = 'rgba(30, 34, 42, .55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-U * 0.05, -U * 0.18);
    ctx.lineTo(U * 0.06, 0);
    ctx.lineTo(-U * 0.04, U * 0.16);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, .5)';
    ctx.beginPath();
    ctx.moveTo(-U * 0.24, -U * 0.12);
    ctx.lineTo(-U * 0.1, -U * 0.25);
    ctx.stroke();
    ctx.restore();
}

// ---------- エサ ----------

/**
 * エサ 1 つ。cx・cy は中心、size は 1 マスの大きさ。ratio は残り時間の割合（1 → 0。apple は使わない）
 * frame はゆらぎ・点滅の時計（ゲームのフレーム）
 */
export function drawFood(ctx, kind, cx, cy, size = CELL, { ratio = 1, frame = 0, calm = false } = {}) {
    const k = size / CELL;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(k, k);
    const U = CELL;
    // 残りわずかなときは点滅する
    if (!calm && kind !== 'apple' && ratio < 0.25 && Math.floor(frame / 8) % 2) ctx.globalAlpha = 0.35;
    if (kind === 'apple') {
        const bob = calm ? 0 : Math.sin(frame / 18) * 0.8;
        ctx.translate(0, bob);
        const g = ctx.createRadialGradient(-U * 0.1, -U * 0.12, U * 0.04, 0, 0, U * 0.4);
        g.addColorStop(0, '#ff9a8a');
        g.addColorStop(1, '#d6302b');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#7a1414';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(0, -U * 0.2);
        ctx.bezierCurveTo(U * 0.12, -U * 0.36, U * 0.4, -U * 0.22, U * 0.35, U * 0.08);
        ctx.bezierCurveTo(U * 0.31, U * 0.3, U * 0.13, U * 0.4, 0, U * 0.33);
        ctx.bezierCurveTo(-U * 0.13, U * 0.4, -U * 0.31, U * 0.3, -U * 0.35, U * 0.08);
        ctx.bezierCurveTo(-U * 0.4, -U * 0.22, -U * 0.12, -U * 0.36, 0, -U * 0.2);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // へたと葉
        ctx.strokeStyle = '#5a3a1a';
        ctx.lineWidth = 2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, -U * 0.2);
        ctx.lineTo(U * 0.03, -U * 0.36);
        ctx.stroke();
        ctx.fillStyle = '#5fd36e';
        ctx.strokeStyle = '#1f6a30';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(U * 0.04, -U * 0.32);
        ctx.quadraticCurveTo(U * 0.22, -U * 0.46, U * 0.3, -U * 0.28);
        ctx.quadraticCurveTo(U * 0.14, -U * 0.22, U * 0.04, -U * 0.32);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = 'rgba(255, 255, 255, .6)';
        ctx.beginPath();
        ctx.ellipse(-U * 0.14, -U * 0.04, U * 0.05, U * 0.08, -0.5, 0, Math.PI * 2);
        ctx.fill();
    } else if (kind === 'gold') {
        const pulse = calm ? 1 : 1 + Math.sin(frame / 7) * 0.06;
        ctx.scale(pulse, pulse);
        // 残り時間の輪
        ctx.strokeStyle = 'rgba(255, 210, 77, .85)';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, U * 0.47, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, ratio)));
        ctx.stroke();
        // とげのある星
        const spikes = 8;
        ctx.beginPath();
        for (let i = 0; i < spikes * 2; i++) {
            const a = (i / (spikes * 2)) * Math.PI * 2 - Math.PI / 2;
            const r = i % 2 ? U * 0.19 : U * 0.37;
            ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.closePath();
        const g = ctx.createRadialGradient(-U * 0.06, -U * 0.08, U * 0.02, 0, 0, U * 0.38);
        g.addColorStop(0, '#fff3b0');
        g.addColorStop(1, '#e6a400');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#8a5a00';
        ctx.lineWidth = 1.5;
        ctx.lineJoin = 'round';
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#8a5a00';
        ctx.beginPath();
        ctx.arc(0, 0, U * 0.06, 0, Math.PI * 2);
        ctx.fill();
    } else {
        // 短くなる実：青紫のしずく形に「−」
        ctx.strokeStyle = 'rgba(160, 190, 255, .85)';
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, U * 0.47, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0, Math.min(1, ratio)));
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, -U * 0.36);
        ctx.bezierCurveTo(U * 0.34, -U * 0.02, U * 0.3, U * 0.34, 0, U * 0.34);
        ctx.bezierCurveTo(-U * 0.3, U * 0.34, -U * 0.34, -U * 0.02, 0, -U * 0.36);
        ctx.closePath();
        const g = ctx.createRadialGradient(-U * 0.08, -U * 0.02, U * 0.02, 0, 0.04, U * 0.38);
        g.addColorStop(0, '#b8c8ff');
        g.addColorStop(1, '#5a4fd0');
        ctx.fillStyle = g;
        ctx.strokeStyle = '#2a2380';
        ctx.lineWidth = 1.6;
        ctx.lineJoin = 'round';
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(-U * 0.11, U * 0.1);
        ctx.lineTo(U * 0.11, U * 0.1);
        ctx.stroke();
    }
    ctx.restore();
}

// ---------- ヘビ ----------

const adjacent = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;

// 2匹目は、青い体に白いしま（色のほかに、模様でも見分ける）
const MATE = { snakeHead: '#8fd0ff', snakeTail: '#3f6fb8', snakeEdge: '#122a4d' };

function drawSnake(ctx, snake, dir, { frame = 0, dead = false, flash = 0, mate = false } = {}) {
    const palette = mate ? MATE : COLORS;
    const U = CELL;
    const n = snake.length;
    const center = (c) => [(c.x + 0.5) * U, (c.y + 0.5) * U];
    const radius = (i) => (i === 0 ? U * 0.46 : U * (0.4 - Math.max(0, i - (n - 4)) * 0.03));
    const colorOf = (i) => mix(palette.snakeHead, palette.snakeTail, n > 1 ? Math.min(1, i / Math.max(6, n - 1)) : 0);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // 体：ふちどり（暗い）→ 色。しっぽから頭の順に重ねる
    for (const pass of [0, 1]) {
        for (let i = n - 1; i >= 0; i--) {
            const [x, y] = center(snake[i]);
            const r = radius(i) + (pass === 0 ? 2 : 0);
            const color = pass === 0 ? palette.snakeEdge : colorOf(i);
            ctx.fillStyle = color;
            ctx.strokeStyle = color;
            if (i < n - 1 && adjacent(snake[i], snake[i + 1])) {
                const [x2, y2] = center(snake[i + 1]);
                ctx.lineWidth = r + radius(i + 1) + (pass === 0 ? 2 : 0);
                ctx.beginPath();
                ctx.moveTo(x, y);
                ctx.lineTo(x2, y2);
                ctx.stroke();
            }
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    // うろこ：1 つおきのマスに、ひし形と黄色い点
    for (let i = 1; i < n; i++) {
        const [x, y] = center(snake[i]);
        if (mate) {
            ctx.strokeStyle = 'rgba(255, 255, 255, .85)';
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.arc(x, y, U * 0.17, 0, Math.PI * 2);
            ctx.stroke();
        } else if (i % 2) {
            ctx.fillStyle = 'rgba(6, 40, 26, .32)';
            ctx.beginPath();
            ctx.moveTo(x, y - U * 0.2);
            ctx.lineTo(x + U * 0.14, y);
            ctx.lineTo(x, y + U * 0.2);
            ctx.lineTo(x - U * 0.14, y);
            ctx.closePath();
            ctx.fill();
        } else {
            ctx.fillStyle = 'rgba(242, 240, 160, .75)';
            ctx.beginPath();
            ctx.arc(x, y, U * 0.07, 0, Math.PI * 2);
            ctx.fill();
        }
    }

    // 頭
    const head = snake[0];
    const [hx, hy] = center(head);
    const [fx, fy] = DIRS[dir];
    const px = -fy;
    const py = fx;
    if (flash > 0) {
        ctx.fillStyle = `rgba(255, 107, 94, ${0.7 * flash})`;
        ctx.beginPath();
        ctx.arc(hx, hy, radius(0), 0, Math.PI * 2);
        ctx.fill();
    }
    // 舌（ときどき出し入れ）
    if (!dead && Math.floor(frame / 30) % 3 === 0) {
        const t0 = [hx + fx * U * 0.42, hy + fy * U * 0.42];
        const t1 = [hx + fx * U * 0.72, hy + fy * U * 0.72];
        ctx.strokeStyle = '#ff5b6e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(t0[0], t0[1]);
        ctx.lineTo(t1[0], t1[1]);
        ctx.moveTo(t1[0], t1[1]);
        ctx.lineTo(t1[0] + fx * 3 + px * 3, t1[1] + fy * 3 + py * 3);
        ctx.moveTo(t1[0], t1[1]);
        ctx.lineTo(t1[0] + fx * 3 - px * 3, t1[1] + fy * 3 - py * 3);
        ctx.stroke();
    }
    // 目
    for (const side of [-1, 1]) {
        const ex = hx + fx * U * 0.1 + px * side * U * 0.19;
        const ey = hy + fy * U * 0.1 + py * side * U * 0.19;
        if (dead) {
            ctx.strokeStyle = '#06100d';
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo(ex - 3, ey - 3);
            ctx.lineTo(ex + 3, ey + 3);
            ctx.moveTo(ex + 3, ey - 3);
            ctx.lineTo(ex - 3, ey + 3);
            ctx.stroke();
        } else {
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(ex, ey, U * 0.13, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#06100d';
            ctx.beginPath();
            ctx.arc(ex + fx * U * 0.04, ey + fy * U * 0.04, U * 0.07, 0, Math.PI * 2);
            ctx.fill();
        }
    }
    ctx.restore();
}

// ---------- 面の壁 ----------

function drawBlock(ctx, x, y) {
    const U = CELL;
    ctx.fillStyle = '#8a6a4a';
    ctx.fillRect(x * U, y * U, U, U);
    ctx.strokeStyle = '#d8b98e';
    ctx.lineWidth = 2;
    ctx.strokeRect(x * U + 2, y * U + 2, U - 4, U - 4);
}

// ---------- 盤 ----------

/**
 * opts：x・y（左上）・cell（1 マスの大きさ）・cols・rows（盤の大きさ）・view（盤の一部だけ見せる { x0, y0, w, h }。マス単位。省くと全部）・calm（揺れ・点滅なし）・snake・dir・rocks・foods・frame・warp・dead・flash・fx・crash
 *   fx：[{ x, y, k, color }] 食べた所に広がる輪（k は 1 → 0）
 */
export function drawField(ctx, opts) {
    const { x = 0, y = 0, cell = CELL, cols = COLS, rows = ROWS, snake = [], dir = 'right', rocks = [], foods = [], frame = 0, warp = false, dead = false, flash = 0, fx = [], crash = null, calm = false } = opts;
    const view = opts.view ?? { x0: 0, y0: 0, w: cols, h: rows };
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(cell / CELL, cell / CELL);
    ctx.beginPath();
    ctx.rect(0, 0, view.w * CELL, view.h * CELL);
    ctx.clip();
    ctx.translate(-view.x0 * CELL, -view.y0 * CELL);
    drawGround(ctx, cols, rows, warp);
    for (const r of rocks) (opts.blocks ? drawBlock : drawRock)(ctx, r.x, r.y);
    for (const f of foods) {
        const total = f.kind === 'gold' ? GOLD_FRAMES : SHRINK_FRAMES;
        const ratio = f.ttl === null || f.ttl === undefined || !total ? 1 : f.ttl / total;
        drawFood(ctx, f.kind, (f.x + 0.5) * CELL, (f.y + 0.5) * CELL, CELL, { ratio, frame, calm });
    }
    if (snake.length) drawSnake(ctx, snake, dir, { frame, dead, flash });
    if (opts.mate) drawSnake(ctx, opts.mate.snake, opts.mate.dir, { frame, dead, mate: true });
    for (const e of fx) {
        ctx.strokeStyle = e.color ?? COLORS.gold;
        ctx.globalAlpha = Math.max(0, e.k);
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc((e.x + 0.5) * CELL, (e.y + 0.5) * CELL, CELL * (0.4 + (1 - e.k) * 0.9), 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
    }
    if (crash) {
        const cx = Math.max(0.3, Math.min(cols - 0.3, crash.x + 0.5)) * CELL;
        const cy = Math.max(0.3, Math.min(rows - 0.3, crash.y + 0.5)) * CELL;
        ctx.strokeStyle = COLORS.red;
        ctx.lineWidth = 3;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            ctx.moveTo(cx + Math.cos(a) * CELL * 0.3, cy + Math.sin(a) * CELL * 0.3);
            ctx.lineTo(cx + Math.cos(a) * CELL * 0.62, cy + Math.sin(a) * CELL * 0.62);
        }
        ctx.stroke();
    }
    ctx.restore();
}

// 一時停止中と終わったあとで、光りなどが消えていれば、絵は変わらない（描き直さない）
export function isStill({ paused, phase, fx, flash }) {
    return (paused || phase === 'over' || phase === 'done') && !fx.length && !flash;
}

// 食べた・ぶつかったときの光りのぶんだけ盤を揺らす・ぶつかった頭を赤くするなどは、ui.js が fx・flash で渡す
export function sceneOf(game, extra = {}) {
    return {
        snake: game.snake,
        dir: game.dir,
        rocks: game.rocks,
        blocks: game.mode === 'stage',
        mate: game.mate,
        foods: game.foods,
        frame: game.frame,
        warp: game.mode === 'warp',
        dead: game.phase === 'over',
        crash: game.phase === 'over' ? game.crash : null,
        ...extra
    };
}

export function drawBoard(ctx, scene) {
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, GEO.W, GEO.H);
    drawField(ctx, { x: 0, y: 0, cell: CELL, cols: COLS, rows: ROWS, ...scene });
}

export { FONT };
