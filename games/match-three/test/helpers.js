import { SIZE, boardFromRows, createGame } from '../public/js/game.js';

// (x + 2y) % 6 の並び：横にも縦にも 3 つ並ばない
export const filler = (x, y) => (x + 2 * y) % 6;

// 下の端に rows（上から下の順）を置き、上は filler で埋めた盤の文字の行（8 行）
export function bottomRows(rows) {
    const top = SIZE - rows.length;
    const out = [];
    for (let y = 0; y < top; y++) out.push(Array.from({ length: SIZE }, (_, x) => String(filler(x, y))).join(''));
    return out.concat(rows.map(row => row.padEnd(SIZE, '.')));
}

// 盤を決めたゲーム（rows は 8 行の文字。'.' は filler で埋める）
export function gameWith(rows, options = {}) {
    const game = createGame({ seed: options.seed ?? 1, mode: options.mode ?? 'score', stage: options.stage ?? 1 });
    const board = boardFromRows(rows);
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!board[y][x]) board[y][x] = { c: filler(x, y) % game.colors, s: 0 };
    game.board = board;
    return game;
}

export const colorsOf = (board) => board.map(row => row.map(g => (g ? g.c : '.')).join('')).join('\n');
