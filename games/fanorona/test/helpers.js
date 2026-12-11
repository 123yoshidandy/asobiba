import Game from '../public/js/game.js';
import { WHITE, BLACK, CELLS, cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：白の [行, 列] の並びと、黒の [行, 列] の並びから
export function boardOf(whites = [], blacks = []) {
    const board = Array(CELLS).fill(0);
    whites.forEach(([r, c]) => { board[cellOf(r, c)] = WHITE; });
    blacks.forEach(([r, c]) => { board[cellOf(r, c)] = BLACK; });
    return board;
}

export const sq = ([r, c]) => cellOf(r, c);

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席（0 が白）
export function gameWith(board, { current = 0, cpu = [false, false], level = 'normal', quiet = 0 } = {}) {
    const game = newGame(cpu);
    game.board = [...board];
    game.current = current;
    game.quiet = quiet;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 動かす（[行, 列] か点の番号で from・to を渡す）
export const move = (game, from, to, kind) => {
    const f = Array.isArray(from) ? sq(from) : from;
    const t = Array.isArray(to) ? sq(to) : to;
    const command = { type: 'move', from: f, to: t };
    if (kind) command.kind = kind;
    if (!game.applyCommand(game.current, command)) throw new Error(`動かせません: ${f}→${t} ${game.lastError}`);
    return game;
};

export const stop = (game) => {
    if (!game.applyCommand(game.current, { type: 'stop' })) throw new Error(`止められません: ${game.lastError}`);
    return game;
};
