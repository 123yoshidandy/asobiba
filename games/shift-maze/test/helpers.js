import Game from '../public/js/game.js';

export const players = (n = 2) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: false }));
export const makeGame = (seed = 1, options = {}, n = 2) => new Game(players(n), { seed, ...options });
