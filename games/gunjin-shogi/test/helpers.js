import Game from '../public/js/game.js';
import { CELLS, TYPES } from '../public/js/rules.js';
import { cpuLayout } from '../public/js/cpu-player.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(seed = 1, cpu) {
    return new Game(players(cpu), { seed });
}

// 両席が配置を出して、対戦が始まった状態にする（配置は CPU と同じ作り方）
export function startedGame(seed = 1, cpu) {
    const game = newGame(seed, cpu);
    [0, 1].forEach(seat => {
        if (!game.applyCommand(seat, cpuLayout(game, seat))) throw new Error(game.lastError);
    });
    return game;
}

// 盤を決める。pieces: { マス: [席, 種類] }。手番も決める（駒の ID は並べた順）
export function setPosition(game, pieces, { current = 0 } = {}) {
    game.phase = 'play';
    game.pieces = [];
    game.board = Array(CELLS).fill(-1);
    Object.entries(pieces).forEach(([sq, [seat, type]]) => {
        if (!TYPES[type]) throw new Error(`知らない駒: ${type}`);
        const id = game.pieces.length;
        game.pieces.push({ id, seat, type, sq: Number(sq), alive: true, moved: false, reach: 0 });
        game.board[Number(sq)] = id;
    });
    game.current = current;
    return game;
}

export function snapshot(game) {
    const { random, lastError, ...rest } = game;
    return JSON.stringify(rest);
}
