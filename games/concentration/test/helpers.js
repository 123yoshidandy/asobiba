import Game, { rankOf } from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 52, size = 2 } = {}) => new Game(players(size), { seed, count });

// 同じ数字の2枚の位置（場に残っているもの）。なければ null
export function findPair(game) {
    const byRank = new Map();
    for (const [index, card] of game.cards.entries()) {
        if (game.taken[index] !== null) continue;
        if (byRank.has(rankOf(card))) return [byRank.get(rankOf(card)), index];
        byRank.set(rankOf(card), index);
    }
    return null;
}

// 違う数字の2枚の位置（場に残っているもの）
export function findMiss(game) {
    const left = game.cards.flatMap((card, index) => (game.taken[index] === null ? [index] : []));
    const other = left.find(index => rankOf(game.cards[index]) !== rankOf(game.cards[left[0]]));
    return other === undefined ? null : [left[0], other];
}

// 手番の人に2枚めくらせる
export function flipTwo(game, [a, b]) {
    const seat = game.turn;
    [a, b].forEach(index => {
        if (!game.applyCommand(seat, { type: 'flip', index })) throw new Error(`${seat} ${index}: ${game.lastError}`);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, cards: game.cards, taken: game.taken, open: game.open, seen: game.seen, turn: game.turn, turns: game.turns,
    phase: game.phase, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
