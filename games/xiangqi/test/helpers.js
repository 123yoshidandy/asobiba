import Game from '../public/js/game.js';
import { cellOf, positionKey, RED, BLACK } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// 盤を作る：[種類, 側, 行, 列] の並びから（種類は rules.js の KING〜PAWN、側は RED・BLACK）
export function boardOf(list) {
    const board = Array(90).fill(0);
    list.forEach(([type, side, r, c]) => { board[cellOf(r, c)] = type | (side << 3); });
    return board;
}

export const sq = (r, c) => cellOf(r, c);

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席（席0が赤）
export function gameWith(board, { current = 0, cpu = [false, false], level = 'normal' } = {}) {
    const game = newGame(cpu);
    game.board = [...board];
    game.current = current;
    game.keys = [positionKey(game.board, current === game.redSeat ? RED : BLACK)];
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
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
