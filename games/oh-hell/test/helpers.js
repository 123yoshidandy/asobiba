import Game, { sortCards, suitOf } from '../public/js/game.js';

export const players = (n = 4, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, n = 4, options = {}) => new Game(players(n), { seed, ...options });

// 手札・切り札・宣言・手番を決める（場は空にして、turn の人が最初の1枚を出す）。bids があれば、宣言が終わって出す段階にする
export function setup(game, { hands, trump, bids, turn }) {
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    if (trump) {
        game.trumpCard = trump;
        game.trump = suitOf(trump);
    }
    game.handSize = game.players[0].hand.length;
    game.trick = [];
    game.plays = [];
    game.players.forEach(p => { p.tricks = 0; });
    if (bids) {
        bids.forEach((bid, seat) => { game.players[seat].bid = bid; });
        game.phase = 'play';
        game.trickNo = 1;
        game.turn = turn ?? (game.dealer() + 1) % game.count;
    } else {
        game.phase = 'bid';
        game.players.forEach(p => { p.bid = null; });
        game.turn = turn ?? (game.dealer() + 1) % game.count;
    }
}

// 手番の人に順に出させる
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

// 手番の人に順に宣言させる
export function bidAll(game, bids) {
    bids.forEach(bid => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'bid', bid })) throw new Error(`${seat} ${bid}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, handSize: game.handSize, trump: game.trump, trumpCard: game.trumpCard, trick: game.trick,
    trickNo: game.trickNo, turn: game.turn, plays: game.plays, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
