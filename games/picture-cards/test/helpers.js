import Game, { sortCards } from '../public/js/game.js';

export const players = (n = 3, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, n = 3, options = {}) => new Game(players(n), { seed, ...options });

// 手札・場・山札・手番を決める
export function setup(game, { hands, field, stock, turn = 0, lastCapture = null }) {
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    if (field) game.field = [...field];
    if (stock) game.stock = [...stock];
    game.turn = turn;
    game.lastCapture = lastCapture;
}

// 手番の人に順に出させる（[card, target] の組。target は省略できる）
export function playCards(game, plays) {
    plays.forEach(([card, target = null]) => {
        const seat = game.turn;
        if (!game.applyCommand(seat, { type: 'play', card, target })) throw new Error(`${seat} ${card}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, stock: game.stock, field: game.field, turn: game.turn, lastCapture: game.lastCapture,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
