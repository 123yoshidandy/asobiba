import Game, { sortCards } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4, options = {}) => new Game(players(count), { seed, ...options });

// 手札・山札・手番などを決める（トリックは空にして、最初の人が始める形にする）
export function setup(game, { hands, stock, turn, round, scores } = {}) {
    game.phase = 'play';
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    if (stock) game.stock = [...stock];
    game.turn = turn ?? game.turn ?? 0;
    game.leader = game.turn;
    game.trick = [];
    game.acted = 0;
    game.trickNo = 1;
    game.played = [];
    if (round !== undefined) game.round = round;
    if (scores) scores.forEach((s, seat) => { game.players[seat].score = s; });
}

// 手番の人に順に出させる
export function playCards(game, cards) {
    cards.forEach(card => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, phase: game.phase, stock: game.stock, trick: game.trick, trickNo: game.trickNo,
    acted: game.acted, leader: game.leader, turn: game.turn, played: game.played, winners: game.winners, logs: game.logs,
    events: game.events, commands: game.commands
});
