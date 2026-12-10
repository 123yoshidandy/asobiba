import Game from '../public/js/game.js';
import { chooseCpuCommand, PROFILES, runCpuStep } from '../public/js/cpu-player.js';

export const newGame = (n = 2, seed = 1) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed });

// 全員 CPU で、終わりまで（上限まで）打たせる
export function playOut(game, level = 'normal', limit = 600) {
    let n = 0;
    while (!game.isOver() && n++ < limit) {
        const seat = game.current;
        if (!runCpuStep(game, PROFILES[level], seat)) throw new Error(`打てなかった: ${game.lastError}`);
    }
    return game;
}

export { chooseCpuCommand, PROFILES };
