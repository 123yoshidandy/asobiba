import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 1, cpu = false) => new Game(players(count, cpu), { seed });

// 場の札と、これからめくる札の並び（先頭が最初にめくる札）を決める（山札の残りは、この並びだけにする）
export function stack(game, field, next) {
    game.field = field;
    game.deck = [...next].reverse();
    game.phase = 'play';
}

export const guess = (game, choice, seat = game.turn) => game.applyCommand(seat, { type: 'guess', choice });

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, field: game.field, deck: game.deck, guesses: game.guesses,
    last: game.last, reason: game.reason, winners: game.winners, logs: game.logs, commands: game.commands
});
