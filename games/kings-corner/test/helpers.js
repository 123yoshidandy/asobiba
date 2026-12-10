import Game, { sortCards, SLOT_COUNT } from '../public/js/game.js';

export const players = (cpu = false, count = 2) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 2) => new Game(players(false, count), { seed, ...options });

// 場・手札・手番・山札を決める（piles は { 番号: [札...] }。ほかは空き）。決めた状態からそのまま操作できる
export function setup(game, { piles = {}, hands, turn = 0, deck = [], idleTurns = 0 }) {
    game.phase = 'play';
    game.piles = Array.from({ length: SLOT_COUNT }, (_, slot) => [...(piles[slot] ?? [])]);
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.deck = [...deck];
    game.turn = turn;
    game.acted = false;
    game.idleTurns = idleTurns;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, scores: game.scores, round: game.round, starter: game.starter, phase: game.phase, piles: game.piles, deck: game.deck,
    turn: game.turn, acted: game.acted, idleTurns: game.idleTurns, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
