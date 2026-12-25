/**
 * 遊び方の図：画面と同じ盤の描画（render.js）と、ゲームのルール（game.js）で、場面ごとの小さな盤を作って描く（docs/help-pictures.md）
 * 遊び方は index.html に直書きなので、節の中の [data-pic] に renderHelpPictures(root) で中身を入れ、canvas に描く
 *   場面：pieces / rotate / drop / clear / hold / versus / swipe
 * 点・列の数字は、game.js の定数から引く。回したあと・消えたあとの盤は、ゲームの操作（applyCommand）を実際に通して作る
 */

import {
    CLEAR_POINTS, COMBO_BONUS, HARD_POINT, LINES_PER_LEVEL, MAX_LEVEL, SOFT_POINT, TOTAL,
    applyCommand, cellsOf, createGame, emptyBoard, ghostOf, raiseRows
} from './game.js';
import { ATTACK } from './versus.js';
import { INFO, PIECES, cellValue } from './pieces.js';
import { COLORS, GEO, drawBoard, drawMini, drawPlayfield, sceneOf } from './render.js';

const fmt = (n) => n.toLocaleString('en-US');
const FONT = "'Hiragino Sans', 'Noto Sans JP', sans-serif";

function label(ctx, text, x, y, color = COLORS.gold, size = 12) {
    ctx.save();
    ctx.font = `800 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = COLORS.ink;
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
}

function arrow(ctx, from, to, color = COLORS.gold) {
    const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(from[0], from[1]);
    ctx.lineTo(to[0] - Math.cos(angle) * 7, to[1] - Math.sin(angle) * 7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(to[0], to[1]);
    ctx.lineTo(to[0] - 11 * Math.cos(angle - 0.45), to[1] - 11 * Math.sin(angle - 0.45));
    ctx.lineTo(to[0] - 11 * Math.cos(angle + 0.45), to[1] - 11 * Math.sin(angle + 0.45));
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

// 下から積んだ盤を作る（rows は上から下の順の文字列。'.' は空き、文字は種類）
function boardOf(rows) {
    const board = emptyBoard();
    rows.forEach((text, i) => {
        const y = TOTAL - rows.length + i;
        text.split('').forEach((ch, x) => { board[y][x] = PIECES.includes(ch) ? cellValue(ch) : 0; });
    });
    return board;
}

// 図用のゲーム（待ちなし）。出てくるブロックは type で決まる
function gameFor(type, rows = [], extra = {}) {
    return createGame(1, 'marathon', { countdown: 0, board: boardOf(rows), queue: [type, ...(extra.queue ?? [])] });
}

const placed = (game, rot, x, y) => { game.piece = { ...game.piece, rot, x, y }; return game; };

// 盤の一部（下から rows 行）を描く
function field(ctx, game, { x, y, cell, rows, cols = 10, flash = [] }) {
    drawPlayfield(ctx, {
        x, y, cell, cols, rows, top: TOTAL - rows,
        board: game.board, piece: game.piece, ghost: game.ghost ?? null, flash
    });
}

/**
 * 場面：size（図の大きさ。論理のピクセル）・draw（描く）・lines（説明の行）
 */
const SCENES = {
    pieces: {
        size: { w: 290, h: 150 },
        draw: (ctx) => {
            PIECES.forEach((type, i) => {
                const row = i < 4 ? 0 : 1;
                const col = i < 4 ? i : i - 4;
                const cx = (row ? 37 : 0) + col * 72 + 36;
                const cy = 36 + row * 72;
                drawMini(ctx, type, cx, cy, 15);
                label(ctx, INFO[type].name, cx, cy + 27, COLORS.text, 11);
            });
        },
        lines: () => ['ブロックは <b>7 種</b>。どれも、正方形が 4 つつながった形です。種類ごとに、色と中の印が違います。']
    },
    rotate: {
        size: { w: 250, h: 100 },
        draw: (ctx) => {
            const before = placed(gameFor('I'), 1, -2, TOTAL - 5);
            const after = gameFor('I');
            placed(after, 1, -2, TOTAL - 5);
            applyCommand(after, { type: 'rotate', dir: 1 });
            const base = { y: 5, cell: 15, rows: 6, cols: 6 };
            field(ctx, before, { ...base, x: 5 });
            field(ctx, after, { ...base, x: 150 });
            arrow(ctx, [104, 50], [145, 50]);
            label(ctx, '回す', 124, 34, COLORS.gold, 12);
            label(ctx, '左へずれた', 198, 94, COLORS.text, 11);
        },
        lines: () => ['壁に押されて回せないときは、<b>左右に 1〜2 マス、または 1 マス上</b>にずらして、入る場所を探します。']
    },
    drop: {
        size: { w: 250, h: 130 },
        draw: (ctx) => {
            const rows = ['..........', 'L.........', 'L.....JJ..', 'LLZZ..JSS.'];
            const game = gameFor('T', rows);
            placed(game, 0, 3, TOTAL - 8);
            game.ghost = ghostOf(game);
            field(ctx, game, { x: 5, y: 5, cell: 13, rows: 9 });
            arrow(ctx, [60, 12], [60, 70], COLORS.gold);
            label(ctx, '影', 112, 98, COLORS.gold, 13);
            arrow(ctx, [150, 62], [150, 108], COLORS.gold);
            label(ctx, '落ちる場所', 195, 65, COLORS.text, 11);
        },
        lines: () => [
            '<b>影</b>（点線の枠）が、このまま落とした場所です。',
            `ソフトドロップは 1 行 <b>${SOFT_POINT}</b> 点、ハードドロップは 1 行 <b>${HARD_POINT}</b> 点。`
        ]
    },
    clear: {
        size: { w: 250, h: 110 },
        draw: (ctx) => {
            const rows = ['..........', '..........', 'ZZLLOOTTS.', 'ZLLTOOTTS.', 'ZSSTTJJJS.', 'ZZSSTLLLS.'];
            const before = gameFor('I', rows);
            placed(before, 1, 7, TOTAL - 8);
            const after = gameFor('I', rows);
            placed(after, 1, 7, TOTAL - 8);
            applyCommand(after, { type: 'hard' });
            const base = { y: 6, cell: 11, rows: 8 };
            field(ctx, before, { ...base, x: 5 });
            field(ctx, after, { ...base, x: 135 });
            arrow(ctx, [118, 50], [132, 50]);
            label(ctx, '4 列！', 190, 22, COLORS.gold, 14);
            label(ctx, `+${fmt(CLEAR_POINTS[4])}`, 190, 38, COLORS.gold, 13);
        },
        lines: () => [
            `1 列 <b>${CLEAR_POINTS[1]}</b>・2 列 <b>${CLEAR_POINTS[2]}</b>・3 列 <b>${CLEAR_POINTS[3]}</b>・4 列 <b>${fmt(CLEAR_POINTS[4])}</b> 点（レベルをかけます）。`,
            `続けて消すと、1 回ごとに <b>${COMBO_BONUS}</b> 点 × 続けた回数 × レベルが足されます。`
        ]
    },
    hold: {
        size: { w: 228, h: 252 },
        draw: (ctx) => {
            const game = createGame(7, 'marathon', { countdown: 0, queue: ['S', 'L', 'I', 'O', 'Z', 'T'] });
            game.hold = 'T';
            ctx.save();
            ctx.scale(0.5, 0.5);
            drawBoard(ctx, sceneOf(game));
            ctx.restore();
            arrow(ctx, [40, 100], [40, 64], COLORS.gold);
            label(ctx, '取っておく', 38, 112, COLORS.gold, 11);
            label(ctx, '次から 5 つ', 190, 120, COLORS.gold, 11);
        },
        lines: () => ['<b>ホールド</b>で、今のブロックと取っておいたブロックを入れ替えます。1 つのブロックにつき 1 回までです。']
    },
    versus: {
        size: { w: 250, h: 120 },
        draw: (ctx) => {
            const mine = gameFor('I', ['ZZLLOOTTS.', 'ZLLTOOTTS.', 'ZSSTTJJJS.', 'ZZSSTLLLS.']);
            placed(mine, 1, 7, TOTAL - 8);
            const rival = gameFor('T', ['ZZ........', 'JZZ.......', 'JJJ..OO...', 'LLL..OO.II']);
            raiseRows(rival, new Array(ATTACK[4]).fill(6));
            const base = { y: 6, cell: 11, rows: 10 };
            field(ctx, mine, { ...base, x: 5 });
            field(ctx, rival, { ...base, x: 135 });
            arrow(ctx, [116, 80], [133, 80], COLORS.red);
            label(ctx, '4 列消し', 60, 18, COLORS.gold, 13);
            label(ctx, `${ATTACK[4]} 列を送る`, 190, 18, COLORS.red, 13);
        },
        lines: () => [`<b>対戦CPU</b>は、消した列が相手の下からせり上がります。2 列消しで <b>${ATTACK[2]}</b>、3 列で <b>${ATTACK[3]}</b>、4 列で <b>${ATTACK[4]}</b> 列です。`]
    },
    swipe: {
        size: { w: 228, h: 252 },
        draw: (ctx) => {
            const game = createGame(11, 'marathon', { countdown: 0, queue: ['J', 'T', 'S', 'Z', 'O', 'I'] });
            placed(game, 0, 3, 6);
            ctx.save();
            ctx.scale(0.5, 0.5);
            drawBoard(ctx, sceneOf(game));
            ctx.restore();
            const cx = 114;
            arrow(ctx, [cx - 6, 118], [cx - 44, 118]);
            arrow(ctx, [cx + 6, 118], [cx + 44, 118]);
            label(ctx, '左右になぞる', cx, 102, COLORS.gold, 11);
            ctx.save();
            ctx.strokeStyle = COLORS.gold;
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(cx, 160, 9, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
            label(ctx, 'タップ：回す', cx, 184, COLORS.gold, 11);
            arrow(ctx, [cx + 56, 150], [cx + 56, 205], COLORS.text);
            label(ctx, '下へ', cx + 56, 216, COLORS.text, 11);
            arrow(ctx, [cx - 56, 205], [cx - 56, 150], COLORS.red);
            label(ctx, 'はじく', cx - 56, 216, COLORS.red, 11);
        },
        lines: () => ['ボタンのかわりに、盤を指でなぞって遊べます。<b>上へはじく</b>とハードドロップです。']
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneSize = (name) => SCENES[name].size;

// 場面を canvas に描く
export function drawScene(name, ctx, pixelRatio = 2) {
    ctx.save();
    ctx.scale(pixelRatio, pixelRatio);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, SCENES[name].size.w, SCENES[name].size.h);
    SCENES[name].draw(ctx);
    ctx.restore();
}

// 場面の HTML（canvas は、あとで drawScene で描く）
export function sceneHtml(name) {
    const { w, h } = SCENES[name].size;
    const caption = SCENES[name].lines().map(line => `<div>${line}</div>`).join('');
    return `<div class="pic"><div class="pic-panel"><canvas class="pic-canvas" data-scene="${name}" width="${w * 2}" height="${h * 2}" style="width:${w}px;height:${h}px" aria-hidden="true"></canvas></div><div class="pic-cap">${caption}</div></div>`;
}

// 遊び方の文の中の数字（ゲームの定数から）
export const HELP_NUMBERS = { soft: SOFT_POINT, hard: HARD_POINT, perLevel: LINES_PER_LEVEL, maxLevel: MAX_LEVEL };

// 遊び方の中の [data-pic] に、場面を入れて描く。[data-num] には定数の数字を入れる（ゲームの初期化で1回呼ぶ）
export function renderHelpPictures(root = document) {
    root.querySelectorAll('[data-num]').forEach(span => {
        const value = HELP_NUMBERS[span.dataset.num];
        if (value !== undefined) span.textContent = String(value);
    });
    root.querySelectorAll('[data-pic]').forEach(slot => {
        const name = slot.dataset.pic;
        if (!SCENES[name]) return;
        slot.innerHTML = sceneHtml(name);
        const canvas = slot.querySelector('canvas');
        const ctx = canvas.getContext('2d');
        if (ctx) drawScene(name, ctx);
    });
}

export { cellsOf };
