import Game from '../public/js/game.js';
import { cellOf, positionKey, CHO, HAN } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export const newGame = (cpu, options = {}) => new Game(players(cpu), options);

// 並びを選び終えた対局（席0が楚で、楚の番）
export function started(cpu, options = {}) {
    const game = newGame(cpu, options);
    game.applyCommand(1, { type: 'setup', formation: 0 });
    game.applyCommand(0, { type: 'setup', formation: 0 });
    return game;
}

// 盤を作る：[種類, 側, 行, 列] の並びから
export function boardOf(list) {
    const board = Array(90).fill(0);
    list.forEach(([type, side, r, c]) => { board[cellOf(r, c)] = type | (side << 3); });
    return board;
}

export const sq = (r, c) => cellOf(r, c);

// 盤を差し替えた対局（途中の局面）。side は手番の側
export function gameWith(board, { side = CHO } = {}) {
    const game = started([false, false]);
    game.board = [...board];
    game.current = side === CHO ? 0 : 1;
    game.keys = [positionKey(game.board, side)];
    // 王手の記録は偶数手目が楚なので、漢の番から始めるときは1手ぶん進めておく
    if (side === HAN) game.gaveCheck = [false];
    return game;
}

export const move = (game, from, to) => {
    if (!game.applyCommand(game.current, { type: 'move', from, to })) throw new Error(`動かせません: ${from}→${to} ${game.lastError}`);
    return game;
};
