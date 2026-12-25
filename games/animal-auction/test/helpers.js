import Game from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 3, seed = 1) => new Game(players(n), { seed });

export function send(game, seat, command) {
    if (!game.applyCommand(seat, command)) throw new Error(`${seat}: ${game.lastError}`);
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, deck: game.deck, turn: game.turn, phase: game.phase, lot: game.lot, trade: game.trade,
    lastSale: game.lastSale, lastTrade: game.lastTrade, winners: game.winners, logs: game.logs, commands: game.commands
});
