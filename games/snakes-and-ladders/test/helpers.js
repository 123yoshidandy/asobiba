import Game from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 2, seed = 1, options = {}) => new Game(players(n), { seed, ...options });

// 次に出るサイコロの目を決める（values を順に出す。尽きたら最後の値を出し続ける）
export function fixDice(game, ...values) {
    let i = 0;
    game.random = () => (values[Math.min(i++, values.length - 1)] - 1) / 6 + 0.01;
}

// 手番の人を、決めたマスに置く
export function place(game, seat, pos) {
    game.players[seat].pos = pos;
}

// その手番の人が、目 value を出す
export function rollWith(game, value, seat = game.turn) {
    fixDice(game, value);
    return game.applyCommand(seat, { type: 'roll' });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, turn: game.turn, round: game.round, phase: game.phase, rolled: game.rolled,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
