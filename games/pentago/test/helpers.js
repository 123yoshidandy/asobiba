import Game from '../public/js/game.js';
import { BLACK, WHITE, emptyBoard, cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：黒・白のマス番号の並びから
export function boardOf(blacks = [], whites = []) {
    const board = emptyBoard();
    blacks.forEach(s => { board[s] = BLACK; });
    whites.forEach(s => { board[s] = WHITE; });
    return board;
}

export const sq = ([r, c]) => cellOf(r, c);

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 手：{ sq, quad, dir } の並びを、交互に打つ
export function playMoves(game, moves) {
    moves.forEach(({ sq: s, quad = 0, dir = 'cw' }) => {
        if (!game.applyCommand(game.current, { type: 'move', sq: s, quad, dir })) throw new Error(`打てません: ${s} ${game.lastError}`);
    });
    return game;
}

// 盤を指定した局面から始めるための、記録を使わない設定（テスト専用：石を直接置く）
export function gameWith(blacks, whites, { current = 0 } = {}) {
    const game = newGame([false, false]);
    game.board = boardOf(blacks, whites);
    game.ply = blacks.length + whites.length;
    game.current = current;
    return game;
}
