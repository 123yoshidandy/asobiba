import Game from '../public/js/game.js';

export const solo = (seed = 1, options = {}) => new Game([{ name: 'P1' }], { seed, ...options });
export const versus = (seed = 1, options = {}) => new Game([{ name: 'P1' }, { name: 'P2' }], { seed, ...options });
