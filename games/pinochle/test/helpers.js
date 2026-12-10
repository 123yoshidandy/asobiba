import Game, { sortCards } from '../public/js/game.js';

export const players = (cpu = false) => Array.from({ length: 2 }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(), { seed, ...options });

// 切り札・手札・手番・山札などを決める（手札は少ない枚数でもよい）
export function setup(game, { trump = 'H', hands, turn, stock = [], trickNo = 1, phase = 'play' }) {
    game.phase = phase;
    game.trump = trump;
    game.trumpCard = null;
    game.stock = [...stock];
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand, trump); });
    game.players.forEach(p => { p.known = []; p.melds = []; p.taken = []; p.bonus = 0; });
    game.turn = turn ?? 1 - game.dealer;
    game.trickNo = trickNo;
    game.trick = [];
    game.played = [];
}

// 手番の人に順に出させる
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, scores: game.scores, round: game.round, dealer: game.dealer, phase: game.phase, trump: game.trump, trumpCard: game.trumpCard,
    stock: game.stock, trick: game.trick, trickNo: game.trickNo, turn: game.turn, played: game.played,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
