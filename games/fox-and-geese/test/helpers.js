import Game from '../public/js/game.js';
import { GOOSE, FOX, cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：がちょうの [行, 列] の並びと、きつねの [行, 列] から
export function boardOf(geese = [], fox = null) {
    const board = Array(49).fill(0);
    geese.forEach(([r, c]) => { board[cellOf(r, c)] = GOOSE; });
    if (fox) board[cellOf(fox[0], fox[1])] = FOX;
    return board;
}

export const sq = ([r, c]) => cellOf(r, c);

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席（0 がきつね）
export function gameWith(board, { variant = 'ortho', current = 0, cpu = [false, false], level = 'normal', stall = 0 } = {}) {
    const game = newGame(cpu, { variant });
    game.board = [...board];
    game.current = current;
    game.stall = stall;
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

export const move = (game, ...path) => {
    if (!game.applyCommand(game.current, { type: 'move', path: path.map(p => (Array.isArray(p) ? sq(p) : p)) })) throw new Error(`動かせません: ${path} ${game.lastError}`);
    return game;
};
