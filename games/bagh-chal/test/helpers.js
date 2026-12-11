import Game from '../public/js/game.js';
import { GOAT, TIGER, cellOf, CELLS } from '../public/js/rules.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu, options = {}) {
    return new Game(players(cpu), options);
}

export const sq = ([r, c]) => cellOf(r, c);

// 盤を作る：ヤギの [行, 列] の並びと、トラの [行, 列] の並びから
export function boardOf(goats = [], tigers = []) {
    const board = Array(CELLS).fill(0);
    goats.forEach(p => { board[sq(p)] = GOAT; });
    tigers.forEach(p => { board[sq(p)] = TIGER; });
    return board;
}

// 盤を差し替えたゲーム（途中の局面を作る）。current：手番の席（0 がヤギ）、inHand：手元のヤギ、captured：取られた数
export function gameWith(board, { current = 0, inHand = 0, captured = 0, cpu = [false, false], level = 'normal' } = {}) {
    const game = newGame(cpu, {});
    game.board = [...board];
    game.current = current;
    game.inHand = inHand;
    game.captured = captured;
    game.positions = new Map();
    game.countPosition();
    game.players.forEach(p => { p.cpuLevel = p.isCPU ? level : null; });
    return game;
}

export function snapshot(game) {
    const { lastError, positions, ...rest } = game;
    return JSON.stringify({ ...rest, positions: [...positions] });
}

export const place = (game, to) => {
    if (!game.applyCommand(game.current, { type: 'place', to: Array.isArray(to) ? sq(to) : to })) throw new Error(`置けません: ${to} ${game.lastError}`);
    return game;
};

export const move = (game, from, to) => {
    const f = Array.isArray(from) ? sq(from) : from;
    const t = Array.isArray(to) ? sq(to) : to;
    if (!game.applyCommand(game.current, { type: 'move', from: f, to: t })) throw new Error(`動かせません: ${f}→${t} ${game.lastError}`);
    return game;
};
