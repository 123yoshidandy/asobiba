import Game from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 4 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 手番を seat にして、手札を決めた局面にする
export function setHands(game, hands, seat = 0) {
    hands.forEach((hand, i) => { game.players[i].hand = [...hand]; });
    Object.assign(game, { phase: 'lead', turn: seat, dealer: seat, attack: null, attacker: null, asking: [], table: [[], [], [], []] });
    return game;
}
