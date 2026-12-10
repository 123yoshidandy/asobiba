import Game from '../public/js/game.js';
import { ATTACKER, DEFENDER, KING, cellOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：攻め手・守り手の [行, 列] の並びと、王の [行, 列] から
export function boardOf(n, attackers = [], defenders = [], king = null) {
    const board = Array(n * n).fill(0);
    attackers.forEach(([r, c]) => { board[cellOf(r, c, n)] = ATTACKER; });
    defenders.forEach(([r, c]) => { board[cellOf(r, c, n)] = DEFENDER; });
    if (king) board[cellOf(king[0], king[1], n)] = KING;
    return board;
}

export const sq = ([r, c], n = 11) => cellOf(r, c, n);

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席（0 が攻め手）
export function gameWith(board, { size = 11, current = 0, cpu = [false, false], level = 'normal' } = {}) {
    const game = newGame(cpu, { size });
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
