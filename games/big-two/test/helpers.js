import Game, { sortCards, analyzePlay } from '../public/js/game.js';

export const makeGame = (seed = 1, { count = 4, rounds = 1, cpu = false } = {}) =>
    new Game(Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu })), { seed, rounds });

// 手札と手番を決める（field は、札の配列と出した席で書く）
export function setup(game, { hands, turn = 0, field = null, opening = null }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.turn = turn;
    game.opening = opening;
    game.field = field ? { seat: field.seat, ...analyzePlay(field.cards) } : null;
    game.passes = 0;
    game.played = [];
}

export const play = (game, seat, cards) => game.applyCommand(seat, { type: 'play', cards });
export const pass = (game, seat) => game.applyCommand(seat, { type: 'pass' });

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, field: game.field, opening: game.opening,
    passes: game.passes, played: game.played, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
