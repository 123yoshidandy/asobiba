import Game from '../public/js/game.js';
import { RED, BLUE, cellOf, emptyBoard } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：赤・青の [行, 列] の並びから
export function boardOf(reds = [], blues = []) {
    const board = emptyBoard();
    reds.forEach(([r, c]) => { board[cellOf(r, c)] = RED; });
    blues.forEach(([r, c]) => { board[cellOf(r, c)] = BLUE; });
    return board;
}

export const sq = ([r, c]) => cellOf(r, c);

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// マスの番号の並びで、交互に置く
export function playSquares(game, squares) {
    squares.forEach(s => {
        if (!game.applyCommand(game.current, { type: 'place', sq: s })) throw new Error(`置けません: ${s} ${game.lastError}`);
    });
    return game;
}
