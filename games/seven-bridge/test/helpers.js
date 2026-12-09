import Game, { sortCards, analyzeMeld } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 4, rounds } = {}) => new Game(players(count), { seed, rounds });

// 札の並びを決めて、引く段階か、出して捨てる段階にする（melds は、札の配列と出した席で書く）
export function setup(game, { hands, turn = 0, phase = 'main', pile = ['2C'], stock, melds = [], mustUse = null, sevens }) {
    game.phase = phase;
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.pile = [...pile];
    if (stock) game.stock = [...stock];
    game.melds = melds.map(({ cards, owner = 0 }, i) => ({ id: `m${i + 1}`, owner, ...analyzeMeld(cards) }));
    game.meldSeq = melds.length;
    game.mustUse = mustUse;
    game.turnActions = 0;
    game.sevens = sevens ?? game.players.map(() => 0);
    game.known = game.players.map(() => []);
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, stock: game.stock, pile: game.pile, melds: game.melds,
    mustUse: game.mustUse, reshuffles: game.reshuffles, sevens: game.sevens, known: game.known, thrown: game.thrown,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
