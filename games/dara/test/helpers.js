import Game from '../public/js/game.js';
import { ptOf, CELLS } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu) {
    return new Game(players(cpu));
}

// マスの名前で盤を作る：{ a5: 1, d3: 2 }（1 白・2 黒）
export function boardOf(named) {
    const board = Array(CELLS).fill(0);
    Object.entries(named).forEach(([name, color]) => { board[ptOf(name)] = color; });
    return board;
}

// 局面を直接置く（席0が白）。手持ちは [席0, 席1]
export function setPosition(game, named, { hand = [0, 0], current = game.firstSeat } = {}) {
    game.board = boardOf(named);
    game.hand = [...hand];
    game.current = current;
    game.mustRemove = false;
    game.phase = hand[0] === 0 && hand[1] === 0 ? 'move' : 'place';
    return game;
}

export const place = (game, seat, name) => game.applyCommand(seat, { type: 'place', pt: ptOf(name) });
export const move = (game, seat, from, to) => game.applyCommand(seat, { type: 'move', from: ptOf(from), to: ptOf(to) });
export const remove = (game, seat, name) => game.applyCommand(seat, { type: 'remove', pt: ptOf(name) });

export function snapshot(game) {
    const { lastError, seen, ...rest } = game;
    return JSON.stringify({ ...rest, seen: [...seen] });
}
