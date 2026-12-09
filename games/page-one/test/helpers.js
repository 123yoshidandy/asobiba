import Game, { sortCards } from '../public/js/game.js';

export const players = (n = 4, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, n = 4, options = {}) => new Game(players(n), { seed, ...options });

// 手札・手番・山札などを決める（場は空にして、turn の人が親になる）
export function setup(game, { hands, turn = 0, stock, discard = [] }) {
    game.phase = 'play';
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    game.turn = turn;
    game.leader = turn;
    game.trick = [];
    if (stock) game.stock = [...stock];
    game.discard = [...discard];
}

// 手番の人に順に出させる（宣言は常にする）
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card, declare: true })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, stock: game.stock, discard: game.discard, trick: game.trick,
    trickNo: game.trickNo, leader: game.leader, turn: game.turn, played: game.played, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
