import Game from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });
export const declare = (game, trump = 'N', level = 'part') => game.applyCommand(game.declarer, { type: 'contract', trump, level });
