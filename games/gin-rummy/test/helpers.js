import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, { target } = {}) => new Game(players(), { seed, target });

// 札の並びを決めて、引く段階か、捨てる段階にする。ふつうの番（はじめの上札のやりとりは終わっている）にする
export function setup(game, { hands, turn = 0, phase = 'discard', pile = ['2C'], stock, taken = null, offer = 0 }) {
    game.phase = phase;
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, 'suit'); });
    game.pile = [...pile];
    if (stock) game.stock = [...stock];
    game.taken = taken;
    game.offer = offer;
    game.known = game.players.map(() => []);
    game.show = null;
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, dealer: game.dealer, offer: game.offer, stock: game.stock, pile: game.pile,
    taken: game.taken, known: game.known, thrown: game.thrown, show: game.show, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
