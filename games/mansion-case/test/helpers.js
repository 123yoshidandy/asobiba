import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4) => new Game(players(count), { seed });
export const playOut = (game, level = 'normal', limit = 2000) => {
    for (let i = 0; i < limit && !game.isOver(); i++) if (!runCpuStep(game, game.actors()[0], level)) break;
    return game;
};
