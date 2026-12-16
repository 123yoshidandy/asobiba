import Game, { sortCards } from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { target, count = 2 } = {}) => new Game(players(count), { seed, target });

// 札の並びを決めて、捨てる段階か、引く段階にする。pile は、捨てた組の並び（いちばん新しい組が最後）
export function setup(game, { hands, turn = 0, phase = 'discard', pile = [['2C']], stock }) {
    game.phase = phase;
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.pile = pile.map((cards, i) => ({ seat: i === 0 ? null : (turn + game.players.length - 1) % game.players.length, cards: [...cards] }));
    if (stock) game.stock = [...stock];
    game.known = game.players.map(() => []);
    game.thrown = game.players.map(() => []);
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, dealer: game.dealer, stock: game.stock, pile: game.pile,
    known: game.known, thrown: game.thrown, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
