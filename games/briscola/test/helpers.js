import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 2) => new Game(players(count), { seed });
export const play = (game, seat, card) => game.applyCommand(seat, { type: 'play', card });
export const playOut = (game) => {
    while (!game.isOver()) play(game, game.turn, game.players[game.turn].hand[0]);
    return game;
};
