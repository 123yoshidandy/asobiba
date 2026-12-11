import Game from '../public/js/game.js';
import { cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: c ? level : null }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：黒・白の [行, 列] の並びから
export function boardOf(first = [], second = [], n = 6) {
    const board = Array(n * n).fill(0);
    first.forEach(([r, c]) => { board[cellOf(r, c, n)] = 1; });
    second.forEach(([r, c]) => { board[cellOf(r, c, n)] = 2; });
    return board;
}

export const sq = ([r, c], n = 6) => cellOf(r, c, n);

// 盤を差し替えた、動かす段階のゲーム（途中の局面を作る）。current：手番の席（0 が黒）
export function gameWith(board, { current = 0, cpu = [false, false], level = 'normal', firstSeat = 0, size = 6 } = {}) {
    const game = newGame(cpu, { size, firstSeat });
    game.board = [...board];
    game.phase = 'play';
    game.current = current;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

// 最初の2手（黒が真ん中の石 (2,2)、白がその右の石を取り除く）を済ませたゲーム
export function openedGame(cpu = [false, false], options = {}) {
    const game = newGame(cpu, options);
    const n = game.n;
    const first = game.firstSeat;
    const h = n / 2 - 1;
    game.applyCommand(first, { type: 'remove', sq: sq([h, h], n) });
    game.applyCommand(1 - first, { type: 'remove', sq: sq([h, h + 1], n) });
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
