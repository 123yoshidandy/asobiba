/**
 * 地雷取り：2人で交互にマスを開け、地雷を多く見つけたほうが勝ち（DOM に触れない。乱数はシード付きだけ）
 * - 地雷を開けたら自分の点になり、続けて開けられる。地雷でなければ番が替わる（数字が 0 なら、つながる範囲が開く）
 * - 地雷の数は奇数。半分を超えて取った時点で終わる（引き分けはない）
 * - 最初の1手の安全はない（地雷を開けるのが得な遊びなので）。旗はない
 * 局面は、seed・board・first（先手の席）・開けたマスの列から再現できる
 */

import { neighborsOf } from './game.js';
import { createRandom, shuffle } from './random.js';

export const DUEL_BOARDS = {
    small: { id: 'small', label: '9×9', cols: 9, rows: 9, mines: 15 },
    large: { id: 'large', label: '16×16', cols: 16, rows: 16, mines: 51 }
};
export const normalizeBoard = (id) => (Object.hasOwn(DUEL_BOARDS, id) ? id : 'small');

export const CLOSED = -1;
export const CLAIMED = -2;

export function createDuel({ seed, board = 'small', first = 0 }) {
    const id = normalizeBoard(board);
    const { cols, rows, mines: mineCount } = DUEL_BOARDS[id];
    const cells = cols * rows;
    const pool = Array.from({ length: cells }, (_, i) => i);
    shuffle(pool, createRandom(seed >>> 0));
    const mines = new Array(cells).fill(0);
    for (const i of pool.slice(0, mineCount)) mines[i] = 1;
    const nb = neighborsOf(cols, rows);
    return {
        seed: seed >>> 0,
        board: id,
        first: first === 1 ? 1 : 0,
        cols,
        rows,
        mineCount,
        mines,
        numbers: mines.map((_, i) => nb[i].reduce((sum, j) => sum + mines[j], 0)),
        opened: new Array(cells).fill(0),
        owner: new Array(cells).fill(null), // 地雷を見つけた席
        scores: [0, 0],
        turn: first === 1 ? 1 : 0,
        winner: null,
        last: null, // 直前に開けた { seat, cell, mine }
        commands: []
    };
}

export const isDuelOver = (duel) => duel.winner !== null;

// マスを開ける。通らなければ null。返り値：{ mine, cells: [開いたマス] }
export function openCell(duel, i) {
    if (isDuelOver(duel) || !Number.isInteger(i) || i < 0 || i >= duel.opened.length || duel.opened[i]) return null;
    const seat = duel.turn;
    const mine = duel.mines[i] === 1;
    const cells = [];
    if (mine) {
        duel.opened[i] = 1;
        duel.owner[i] = seat;
        cells.push(i);
        duel.scores[seat]++;
        if (duel.scores[seat] * 2 > duel.mineCount) duel.winner = seat;
    } else {
        const nb = neighborsOf(duel.cols, duel.rows);
        const stack = [i];
        while (stack.length) {
            const c = stack.pop();
            if (duel.opened[c] || duel.mines[c]) continue;
            duel.opened[c] = 1;
            cells.push(c);
            if (duel.numbers[c] === 0) stack.push(...nb[c]);
        }
        duel.turn = 1 - seat;
    }
    duel.last = { seat, cell: i, mine };
    duel.commands.push(i);
    return { mine, cells };
}

export function replayDuel({ seed, board, first, commands }) {
    const duel = createDuel({ seed, board, first });
    for (const i of commands) if (!openCell(duel, i)) throw new Error('記録の操作が通りません');
    return duel;
}

// だれにでも見えるものだけ（CPU とヒントはこれだけを使う。閉じたマスの地雷は入れない）
export function duelView(duel) {
    return {
        cols: duel.cols,
        rows: duel.rows,
        mineCount: duel.mineCount,
        cells: duel.opened.map((open, i) => (!open ? CLOSED : duel.owner[i] !== null ? CLAIMED : duel.numbers[i]))
    };
}
