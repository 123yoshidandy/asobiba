import Game from '../public/js/game.js';
import { sortCards } from '../public/js/rules.js';

export const players = (cpu = false) => ['P1', 'P2', 'P3', 'P4'].map(name => ({ name, isCPU: cpu }));
export const makeGame = (seed = 1, { length = 'r4', cpu = false } = {}) => new Game(players(cpu), { seed, length });

// 出し合いの局面を作る
export function setupPlay(game, { hands, turn = 0 }) {
    game.phase = 'play';
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, game.level); });
    game.turn = turn;
    game.field = null;
    game.passes = 0;
    game.passed = [false, false, false, false];
    game.finished = [];
}

export const play = (game, seat, cards) => game.applyCommand(seat, { type: 'play', cards });
export const pass = (game, seat) => game.applyCommand(seat, { type: 'pass' });
