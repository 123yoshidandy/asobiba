import Game from '../public/js/game.js';
import { cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：先手・後手の [行, 列] の並びから
export function boardOf(first = [], second = []) {
    const board = Array(81).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c)] = 2; });
    return board;
}

export const sq = ([r, c]) => cellOf(r, c);

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席（0 が先手）
export function gameWith(board, { rule = 'five', current = 0, cpu = [false, false], level = 'normal', firstSeat = 0 } = {}) {
    const game = newGame(cpu, { rule, firstSeat });
    game.board = [...board];
    game.current = current;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

export function snapshot(game) {
    const { lastError, repeats, ...rest } = game;
    return JSON.stringify(rest);
}

export const move = (game, from, to) => {
    if (!game.applyCommand(game.current, { type: 'move', from, to })) throw new Error(`動かせません: ${from}→${to} ${game.lastError}`);
    return game;
};
