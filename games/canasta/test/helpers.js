import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, { target } = {}) => new Game(players(), { seed, target });

// 札の並び・組・山を決めて、引く段階か、組を出す段階にする
export function setup(game, { hands, melds, turn = 0, phase = 'meld', pile = ['9D0'], stock, scores } = {}) {
    game.phase = phase;
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    if (melds) melds.forEach((list, seat) => { game.players[seat].melds = list.map(([rank, cards]) => ({ rank, cards: [...cards] })); });
    if (scores) scores.forEach((score, seat) => { game.players[seat].score = score; });
    game.players.forEach(p => { p.red3 = []; });
    game.pile = [...pile];
    if (stock) game.stock = [...stock];
    game.known = game.players.map(() => []);
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, turn: game.turn, dealer: game.dealer, stock: game.stock, pile: game.pile,
    known: game.known, thrown: game.thrown, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});

// 札を組にしたもの（[数字, 札の並び]）
export const KINGS = ['K', ['KS0', 'KH0', 'KD0']];
export const ACES = ['A', ['AS0', 'AH0', 'AD0']];
