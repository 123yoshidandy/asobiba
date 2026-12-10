import Game, { DECK, SUITS } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4) => new Game(players(count), { seed });

// 札を並べて、手札・出したブック・山札（末尾から引く）・手番を決める
export function setup(game, { hands = [], books = [], pond = [], turn = 0 }) {
    game.players.forEach((p, seat) => {
        p.hand = [...(hands[seat] ?? [])];
        p.books = [...(books[seat] ?? [])];
    });
    game.pond = [...pond];
    game.phase = 'play';
    game.winners = [];
    game.turn = turn;
}

// 全部の札の数（山札・手札・出したブック）
export const allCards = (game) => [
    ...game.pond,
    ...game.players.flatMap(p => [...p.hand, ...p.books.flatMap(rank => SUITS.map(suit => rank + suit))])
];
export const isWholeDeck = (game) => {
    const cards = allCards(game);
    return cards.length === DECK.length && new Set(cards).size === DECK.length;
};

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, pond: game.pond, winners: game.winners,
    asks: game.asks, logs: game.logs, events: game.events, commands: game.commands
});
