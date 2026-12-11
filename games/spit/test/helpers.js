import Game from '../public/js/game.js';

export const players = (cpu = false) => [{ name: 'P1', isCPU: cpu }, { name: 'P2', isCPU: cpu }];
export const makeGame = (seed = 1, cpu = false) => new Game(players(cpu), { seed });

// 局面を決める。cols は席ごとの 5 列（下の札から上へ）、piles は場の山、draws は山札（最後が一番上）
export function setup(game, { cols, piles, draws = [[], []], turn = 0, played = 0, passes = 0 }) {
    game.players.forEach((p, seat) => {
        p.cols = cols[seat].map(stack => [...stack]);
        while (p.cols.length < 5) p.cols.push([]);
        p.draw = [...draws[seat]];
    });
    game.centers = piles.map(pile => [...pile]);
    game.turn = turn;
    game.played = played;
    game.passes = passes;
}

export const play = (game, col, pile) => game.applyCommand(game.turn, { type: 'play', col, pile });
export const pass = (game) => game.applyCommand(game.turn, { type: 'pass' });
export const endTurn = (game) => game.applyCommand(game.turn, { type: 'endTurn' });

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, centers: game.centers, passes: game.passes, played: game.played,
    flips: game.flips, winners: game.winners, reason: game.reason, logs: game.logs, events: game.events, commands: game.commands
});
