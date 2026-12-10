import Game, { sortCards } from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 2, rounds, cpu = false } = {}) => new Game(players(count, cpu), { seed, rounds });

// 札の並びを決めて、引く段階か、出す・捨てる段階にする
export function setup(game, { hands, turn = 0, phase = 'play', pile = ['2C'], stock, taken = null, table }) {
    game.phase = phase;
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, 'suit'); });
    game.pile = [...pile];
    if (stock) game.stock = [...stock];
    game.taken = taken;
    game.known = game.players.map(() => []);
    if (table) game.table = table;
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, starter: game.starter, stock: game.stock, pile: game.pile,
    taken: game.taken, known: game.known, thrown: game.thrown, table: game.table, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
