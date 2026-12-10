import Game from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 2, seed = 1, options = {}) => new Game(players(n), { seed, ...options });

// 次に振る目を決める（出る順に渡す）。使い切ったら、元の乱数に戻る
export function rig(game, ...faces) {
    const original = game.random;
    const queue = [...faces];
    game.random = () => (queue.length > 0 ? (queue.shift() - 0.5) / 6 : original());
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, open: game.open, dice: game.dice, turn: game.turn, round: game.round, phase: game.phase,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands, lastTurn: game.lastTurn
});

// 振ってから、伏せられる最初の組み合わせを伏せる、を手番が変わるまで繰り返す
export function playTurn(game) {
    const seat = game.turn;
    const round = game.round;
    for (let i = 0; i < 100 && game.turn === seat && game.round === round && !game.isOver(); i++) {
        if (game.phase === 'roll') {
            if (!game.applyCommand(seat, { type: 'roll', dice: 2 })) throw new Error(game.lastError);
        } else if (!game.applyCommand(seat, { type: 'shut', tiles: game.combos()[0] })) throw new Error(game.lastError);
    }
}
