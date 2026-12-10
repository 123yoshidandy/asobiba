import Game from '../public/js/game.js';

export const players = (cpu = [false, true], level = 'normal') => cpu.map((c, i) => ({ name: `P${i}`, isCPU: c, cpuLevel: level }));

export function newGame(cpu) {
    return new Game(players(cpu));
}

// 盤を直接決める（14マスの配列。穴 0〜5・ストア 6・穴 7〜12・ストア 13）
export function setPosition(game, board, current = 0) {
    game.board = [...board];
    game.current = current;
    return game;
}

export function snapshot(game) {
    const { lastError, ...rest } = game;
    return JSON.stringify(rest);
}
