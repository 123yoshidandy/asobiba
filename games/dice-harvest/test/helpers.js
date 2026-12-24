import Game from '../public/js/game.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));

// 席0の番から始める局面
export function makeGame(seed = 1, count = 3, options = {}) {
    const game = new Game(players(count), { seed, ...options });
    game.turn = 0;
    return game;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, center: game.center, removed: game.removed, turn: game.turn, phase: game.phase, rolled: game.rolled,
    kept: game.kept, last: game.last, winners: game.winners, deadline: game.deadline, logs: game.logs, commands: game.commands
});
