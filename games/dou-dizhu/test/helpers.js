import Game, { analyzePlay, sortCards } from '../public/js/game.js';

export const players = (cpu = false) => ['P1', 'P2', 'P3'].map(name => ({ name, isCPU: cpu }));
export const makeGame = (seed = 1, { rounds = 1, cpu = false } = {}) => new Game(players(cpu), { seed, rounds });

// 叫びを終えて、出す段階にする（手札・地主・場などを決める。field は、札の配列と出した席で書く）
export function setupPlay(game, { hands, landlord = 0, base = 1, turn = landlord, field = null, plays = [1, 0, 0], bombs = 0 }) {
    game.phase = 'play';
    game.landlord = landlord;
    game.base = base;
    game.highBid = { seat: landlord, points: base };
    game.bids = [{ seat: landlord, points: base }];
    game.bidTurn = null;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.turn = turn;
    game.field = field ? { seat: field.seat, ...analyzePlay(field.cards) } : null;
    game.passes = 0;
    game.plays = [...plays];
    game.bombs = bombs;
    game.played = [];
}

export const play = (game, seat, cards) => game.applyCommand(seat, { type: 'play', cards });
export const pass = (game, seat) => game.applyCommand(seat, { type: 'pass' });
export const bid = (game, seat, points) => game.applyCommand(seat, { type: 'bid', points });

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, bidTurn: game.bidTurn, bids: game.bids, highBid: game.highBid,
    landlord: game.landlord, base: game.base, bottom: game.bottom, field: game.field, passes: game.passes, plays: game.plays, bombs: game.bombs,
    played: game.played, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands, redeals: game.redeals
});
