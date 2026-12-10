import Game from '../public/js/game.js';
import { ORANGE, VIOLET, cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：橙・紫の [行, 列] の並びから
export function boardOf(n, oranges = [], violets = []) {
    const board = Array(n * n).fill(0);
    oranges.forEach(([r, c]) => { board[cellOf(r, c, n)] = ORANGE; });
    violets.forEach(([r, c]) => { board[cellOf(r, c, n)] = VIOLET; });
    return board;
}

export const sq = ([r, c], n = 8) => cellOf(r, c, n);

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席
export function gameWith(board, { size = 8, current = 0, cpu = [false, false], level = 'normal' } = {}) {
    const game = newGame(cpu, { size });
    game.board = [...board];
    game.current = current;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

export const move = (game, from, to) => {
    if (!game.applyCommand(game.current, { type: 'move', from, to })) throw new Error(`動かせません: ${from}→${to} ${game.lastError}`);
    return game;
};
