import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 2, options = {}) => new Game(players(count), { seed, ...options });
export const snapshot = (game) => JSON.stringify({ ...game, random: undefined, lastError: undefined });
