import Game, { sortHand } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4) => new Game(players(count), { seed });

// 手札・合計・山札・手番・向きを決める（脱落していない全員の状態を、テストの都合で組み立てる）
export function setup(game, { hands, total = 0, turn = 0, dir = 1, drawPile = ['2C', '3C', '5C', '6C', '7C', '8C'], discards = ['2D'] }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = sortHand([...hand]); game.players[seat].alive = true; });
    game.drawPile = [...drawPile];
    game.discardPile = [...discards];
    game.total = total;
    game.dir = dir;
    game.turn = turn;
    game.out = [];
    game.phase = 'play';
    game.winners = [];
}

export const play = (game, card, delta = null) => game.applyCommand(game.turn, { type: 'play', card, delta });

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, dir: game.dir, total: game.total, drawPile: game.drawPile,
    discardPile: game.discardPile, out: game.out, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
