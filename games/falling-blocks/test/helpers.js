import { COLS, TOTAL, createGame, emptyBoard } from "../public/js/game.js";

// 下から n 行目（1 が一番下）を、穴の列を除いて埋めた盤を作る（ホールは holes に書いた列）
export function boardWithRows(rows) {
    const board = emptyBoard();
    for (const { fromBottom, holes = [], value = 1 } of rows) {
        const y = TOTAL - fromBottom;
        for (let x = 0; x < COLS; x++) board[y][x] = holes.includes(x) ? 0 : value;
    }
    return board;
}

// すぐ遊べる状態のゲーム（はじめの待ちなし）。queue で出てくる順を決める
export function quickGame(mode = 'marathon', options = {}) {
    return createGame(options.seed ?? 1, mode, { countdown: 0, ...options });
}

// ---------- 簡単なボット（テストと scripts/bot-bench.mjs 用） ----------
import { applyCommand, step } from '../public/js/game.js';
import { CELLS } from '../public/js/pieces.js';

function landing(board, type, rot, x) {
    const cells = CELLS[type][rot];
    const free = (dy) => cells.every(([cx, cy]) => {
        const px = x + cx;
        const py = dy + cy;
        return px >= 0 && px < COLS && py < TOTAL && !board[py][px];
    });
    if (!free(0)) return null;
    let y = 0;
    while (free(y + 1)) y++;
    return y;
}

// 置いたあとの盤の良さ（低く・穴が少なく・平らに・列がたくさん消える）
function evaluate(board, type, rot, x, y) {
    const next = board.map(row => row.slice());
    for (const [cx, cy] of CELLS[type][rot]) next[y + cy][x + cx] = 1;
    const full = next.filter(row => row.every(Boolean)).length;
    const rows = next.filter(row => !row.every(Boolean));
    const grid = [...Array.from({ length: full }, () => new Array(COLS).fill(0)), ...rows];
    const heights = [];
    let holes = 0;
    for (let c = 0; c < COLS; c++) {
        let top = grid.findIndex(row => row[c]);
        if (top < 0) top = TOTAL;
        heights.push(TOTAL - top);
        for (let r = top; r < TOTAL; r++) if (!grid[r][c]) holes++;
    }
    const bump = heights.slice(1).reduce((sum, h, i) => sum + Math.abs(h - heights[i]), 0);
    return -0.5 * heights.reduce((a, b) => a + b, 0) - 7 * holes - 0.3 * bump + 8 * full;
}

// 今のブロックの置き場所を選んで、操作の並び（回す → 動かす → 落とす）にする
export function planMove(game) {
    const { piece, board } = game;
    let best = null;
    for (let rot = 0; rot < 4; rot++) {
        for (let x = -2; x < COLS; x++) {
            const y = landing(board, piece.type, rot, x);
            if (y === null) continue;
            const score = evaluate(board, piece.type, rot, x, y);
            if (!best || score > best.score) best = { score, rot, x };
        }
    }
    if (!best) return [{ type: 'hard' }];
    const commands = [];
    for (let i = 0; i < best.rot; i++) commands.push({ type: 'rotate', dir: 1 });
    // 回したあとの枠の位置はずれることがあるので、動かしたい量は、回したあとの位置で決める
    commands.push({ type: 'move-to', x: best.x, rot: best.rot });
    commands.push({ type: 'hard' });
    return commands;
}

/**
 * ボットで遊ぶ。1 フレームに 1 操作ずつ入れる。返り値：game（終わるか、maxFrames で止まる）
 */
export function playBot(seed, mode = 'marathon', { maxFrames = 60 * 60 * 6 } = {}) {
    const game = createGame(seed, mode);
    let plan = [];
    while ((game.phase === 'countdown' || game.phase === 'play') && game.frame < maxFrames) {
        if (game.phase === 'play' && game.piece) {
            if (!plan.length) plan = planMove(game);
            let command = plan[0];
            if (command.type === 'move-to') {
                const dx = command.x - game.piece.x;
                if (dx === 0) { plan.shift(); command = plan[0]; } else command = { type: 'move', dir: Math.sign(dx) };
            } else plan.shift();
            if (command.type === 'hard') plan = [];
            applyCommand(game, command);
        }
        step(game);
    }
    return game;
}
