import Game from '../public/js/game.js';
import { ptOf, CELLS, phaseOf } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu) {
    return new Game(players(cpu));
}

// 点の名前で盤を作る：{ 1: 1, 5: 2 }（1 白・2 黒。名前は 1〜9）
export function boardOf(named) {
    const board = Array(CELLS).fill(0);
    Object.entries(named).forEach(([name, color]) => { board[ptOf(name)] = color; });
    return board;
}

// 局面を直接置く（席0が白）。置いた駒の数で、置く段階か動かす段階かを決める。同じ局面の回数は、その局面を1回目として数え直す
export function setPosition(game, named, { current = game.firstSeat } = {}) {
    game.board = boardOf(named);
    game.current = current;
    game.phase = phaseOf(game.board);
    game.seen = new Map([[`${game.board.join('')}|${game.current}`, 1]]);
    return game;
}

export const place = (game, seat, to) => game.applyCommand(seat, { type: 'place', to: ptOf(to) });
export const move = (game, seat, from, to) => game.applyCommand(seat, { type: 'move', from: ptOf(from), to: ptOf(to) });

// 白・黒が交互に置いて、8個を置き終える（白 = 席0）。点の名前の並び
export function placeAll(game, names) {
    names.forEach((name, i) => {
        if (!place(game, i % 2 === 0 ? game.firstSeat : 1 - game.firstSeat, name)) throw new Error(`置けません: ${name} (${game.lastError})`);
    });
    return game;
}

// 置き終えて、勝負が決まっていない並び（白 1 3 5 6 ／ 黒 2 4 7 9 を置いた形。空きは 8）
export const SETTLED = ['1', '2', '3', '4', '6', '7', '5', '9'];

export function snapshot(game) {
    const { lastError, seen, ...rest } = game;
    return JSON.stringify({ ...rest, seen: [...seen] });
}
