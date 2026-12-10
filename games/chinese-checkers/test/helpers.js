import Game from '../public/js/game.js';
import { holeAt } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

// (行, x) の穴の番号
export const at = (row, x) => holeAt(row, x);

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}

// 盤を空にして、席ごとの駒を [行, x] の並びで置く
export function setBoard(game, byseat) {
    game.board.fill(0);
    Object.entries(byseat).forEach(([seat, list]) => list.forEach(([r, x]) => { game.board[holeAt(r, x)] = Number(seat) + 1; }));
    return game;
}

// 最初に動ける手（先頭の手）で、n 手進める
export function playFirstMoves(game, n) {
    for (let i = 0; i < n && !game.isOver(); i++) {
        const move = game.moves()[0];
        if (!game.applyCommand(game.current, { type: 'move', path: move.path })) throw new Error(`動かせません: ${game.lastError}`);
    }
    return game;
}
