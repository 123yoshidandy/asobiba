import Game, { sortHand } from '../public/js/game.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 3) => new Game(players(count), { seed });

// 手札・場・手番を決める（ラウンドの途中の状態にする）。hands[seat] は3枚、table は3枚
export function setup(game, { hands, table = ['7S', '8H', '9D'], turn = 0, knocker = null, remaining = 0 }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = sortHand(hand); });
    game.table = [...table];
    game.turn = turn;
    game.knocker = knocker;
    game.remaining = remaining;
    game.known = game.players.map(() => []);
    game.players.forEach(p => { p.turns = 0; });
    game.lastAction = null;
}

export const cmd = (game, command, seat = game.turn) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, round: game.round, turn: game.turn, dealer: game.dealer, table: game.table, knocker: game.knocker,
    remaining: game.remaining, known: game.known, lastAction: game.lastAction, lastRound: game.lastRound, winners: game.winners, logs: game.logs, commands: game.commands
});

export { sortHand };
