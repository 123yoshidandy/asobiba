import Game from '../public/js/game.js';

export const players = (n = 2, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}) => new Game(players(2), { seed, ...options });

export const snapshot = (game) => JSON.stringify({
    players: game.players, turn: game.turn, round: game.round, piles: game.piles, initial: game.initial, lastMove: game.lastMove,
    phase: game.phase, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});

// 席の手番どおりに、(pile, count) の列を打つ
export function playMoves(game, moves) {
    moves.forEach(([pile, count]) => {
        if (!game.applyCommand(game.turn, { type: 'take', pile, count })) throw new Error(game.lastError);
    });
}
