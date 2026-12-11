import Game, { sortHand } from '../public/js/game.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, stock = 20) => new Game(players(), { seed, stock });

// 局面を決める：手札・個人の山札（最後の札が一番上）・捨て札の山・組み上げの山・手番
export function setup(game, { hands, stocks, discards, builds, turn = 0, drawPile }) {
    hands?.forEach((hand, seat) => { game.players[seat].hand = sortHand([...hand]); });
    stocks?.forEach((stock, seat) => { game.players[seat].stock = [...stock]; });
    discards?.forEach((piles, seat) => { game.players[seat].discards = Array.from({ length: 4 }, (_, i) => [...(piles[i] ?? [])]); });
    if (builds) game.builds = Array.from({ length: 4 }, (_, i) => [...(builds[i] ?? [])]);
    if (drawPile) game.drawPile = [...drawPile];
    game.turn = turn;
    game.progressed = false;
}

export const playHand = (game, card, to) => game.applyCommand(game.turn, { type: 'play', from: 'hand', card, to });
export const playStock = (game, to) => game.applyCommand(game.turn, { type: 'play', from: 'stock', to });
export const playDiscard = (game, slot, to) => game.applyCommand(game.turn, { type: 'play', from: 'discard', slot, to });
export const discard = (game, card, to) => game.applyCommand(game.turn, { type: 'discard', card, to });
export const pass = (game) => game.applyCommand(game.turn, { type: 'pass' });

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, drawPile: game.drawPile, builds: game.builds, completed: game.completed,
    idle: game.idle, winners: game.winners, stalled: game.stalled, logs: game.logs, events: game.events, commands: game.commands
});
