import Game, { emptyTrack } from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 3, seed = 1) => new Game(players(n), { seed });

// 道を決める（spaces は { マス: [下から上への頭の番号] }）
export function setTrack(game, spaces) {
    game.track = emptyTrack();
    Object.entries(spaces).forEach(([space, list]) => { game.track[space] = [...list]; });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, track: game.track, traps: game.traps, rolled: game.rolled, taken: game.taken, finals: game.finals,
    leg: game.leg, phase: game.phase, turn: game.turn, history: game.history, finalResults: game.finalResults,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
