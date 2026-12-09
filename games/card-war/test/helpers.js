import Game from '../public/js/game.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, mode = 'basic') => new Game(players(), { seed, mode });

// 手札を決める（配り直さず、場も戻す）
export function setup(game, { hands }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = [...hand]; });
    game.chosen = [null, null];
    game.pot = { up: [], down: [[], []] };
    game.phase = 'play';
}

// 2人が、それぞれ上から index 番目の札を出す
export const play = (game, a = 0, b = 0) => game.applyCommand(0, { type: 'play', index: a }) && game.applyCommand(1, { type: 'play', index: b });

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, chosen: game.chosen, rounds: game.rounds, pot: game.pot, last: game.last,
    habits: game.habits, winners: game.winners, reason: game.reason, logs: game.logs, events: game.events, commands: game.commands
});
