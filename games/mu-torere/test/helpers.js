import Game from '../public/js/game.js';
import { ptOf, CELLS } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu) {
    return new Game(players(cpu));
}

// 点の名前で盤を作る：{ 1: 1, 中: 2 }（1 白・2 黒。名前は外周が 1〜8、中央が「中」）
export function boardOf(named) {
    const board = Array(CELLS).fill(0);
    Object.entries(named).forEach(([name, color]) => { board[ptOf(name)] = color; });
    return board;
}

// 局面を直接置く（席0が白）。同じ局面の回数は、その局面を1回目として数え直す
export function setPosition(game, named, { current = game.firstSeat } = {}) {
    game.board = boardOf(named);
    game.current = current;
    game.seen = new Map([[`${game.board.join('')}|${game.current}`, 1]]);
    return game;
}

export const move = (game, seat, from, to) => game.applyCommand(seat, { type: 'move', from: ptOf(from), to: ptOf(to) });

export function snapshot(game) {
    const { lastError, seen, ...rest } = game;
    return JSON.stringify({ ...rest, seen: [...seen] });
}
