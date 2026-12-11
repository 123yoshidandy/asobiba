import Game, { sortHand, suitOf } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4, rounds = 3, extra = {}) => new Game(players(count), { seed, rounds, ...extra });

// 手札・場・山札・手番を決める（宣言されたスートは、場の札のスートにする）
export function setup(game, { hands, top, suit, turn = 0, drawPile = ['2C', '3C', '4C'], discards = [], pending = 0 }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = sortHand([...hand]); });
    game.drawPile = [...drawPile];
    game.discardPile = [...discards, top];
    game.suit = suit ?? suitOf(top);
    game.drew = false;
    game.pending = pending;
    game.mauMissed = null;
    game.called = game.players.map(() => false);
    game.lacks = game.players.map(() => []);
    game.turn = turn;
}

export const play = (game, card, suit = null, mau = false) => game.applyCommand(game.turn, { type: 'play', card, suit, mau });
export const draw = (game) => game.applyCommand(game.turn, { type: 'draw' });
export const pass = (game) => game.applyCommand(game.turn, { type: 'pass' });
export const catchMau = (game) => game.applyCommand(game.turn, { type: 'catch' });

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, round: game.round, turn: game.turn, drawPile: game.drawPile, discardPile: game.discardPile,
    suit: game.suit, drew: game.drew, pending: game.pending, mauMissed: game.mauMissed, called: game.called, lacks: game.lacks,
    totals: game.totals, history: game.history, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
