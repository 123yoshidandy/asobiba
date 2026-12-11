import Game, { sortHand } from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4, rounds = 3) => new Game(players(count), { seed, rounds });

// 最初の2枚を表にし終えた状態にする（各自、位置 0 と 1 を表にする）。始める人から本番
export function startPlay(game) {
    for (let guard = 0; guard < 100 && game.step === 'setup'; guard++) {
        const seat = game.turn;
        const pos = game.downPositions(seat)[0];
        if (!game.applyCommand(seat, { type: 'reveal', pos })) throw new Error(game.lastError);
    }
    return game;
}

// 6枚・表裏・山札・捨て札・手番・手順を決める。grids[seat] は6枚、ups[seat] は表の位置の一覧（省くと全部伏せ）
export function setup(game, { grids, ups = [], drawPile = ['2C', '3C', '4C'], discards = ['9D'], turn = 0, step = 'draw' }) {
    grids.forEach((grid, seat) => {
        game.players[seat].grid = [...grid];
        game.players[seat].up = grid.map((_, pos) => (ups[seat] ?? []).includes(pos));
    });
    game.drawPile = [...drawPile];
    game.discardPile = [...discards];
    game.held = null;
    game.heldFrom = null;
    game.ender = null;
    game.turnCount = 0;
    game.step = step;
    game.turn = turn;
}

export const cmd = (game, command, seat = game.turn) => game.applyCommand(seat, command);

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, step: game.step, round: game.round, turn: game.turn, drawPile: game.drawPile, discardPile: game.discardPile,
    held: game.held, heldFrom: game.heldFrom, ender: game.ender, turnCount: game.turnCount, totals: game.totals, history: game.history, winners: game.winners,
    logs: game.logs, events: game.events, commands: game.commands
});

export { sortHand };
