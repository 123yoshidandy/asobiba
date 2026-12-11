import Game, { sortTiles } from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, { count = 2, cpu = false } = {}) => new Game(players(count, cpu), { seed });

// 手札・場・山を決めて、自分の番にする
export function setup(game, { hands, turn = 0, table = [], stock, melded }) {
    game.phase = 'play';
    game.turn = turn;
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortTiles(hand); });
    game.table = table.map(set => [...set]);
    if (stock) game.stock = [...stock];
    if (melded) melded.forEach((flag, seat) => { game.players[seat].melded = flag; });
}

export const send = (game, seat, command) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, stock: game.stock, table: game.table, passes: game.passes,
    winners: game.winners, deltas: game.deltas, lastMove: game.lastMove, logs: game.logs, commands: game.commands
});
