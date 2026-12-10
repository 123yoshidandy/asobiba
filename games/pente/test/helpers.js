import Game from '../public/js/game.js';
import { BLACK, WHITE, cellOf, emptyBoard } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：黒・白の [行, 列] の並びから
export function boardOf(blacks = [], whites = []) {
    const board = emptyBoard();
    blacks.forEach(([r, c]) => { board[cellOf(r, c)] = BLACK; });
    whites.forEach(([r, c]) => { board[cellOf(r, c)] = WHITE; });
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

// 盤の状態から、手番の色を指定して続きを遊べるゲームを作る（石の並べ方を直接指定する。置いた手の数は石の数）
export function gameFrom(blacks, whites, { current = 0, options = {}, pairs = [0, 0] } = {}) {
    const game = newGame([false, false], options);
    game.board = boardOf(blacks, whites);
    game.ply = blacks.length + whites.length;
    game.current = current;
    game.pairs = [...pairs];
    return game;
}
