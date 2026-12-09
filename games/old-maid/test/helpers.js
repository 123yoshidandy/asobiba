import Game from '../public/js/game.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 4, mode = 'baba') => new Game(players(count), { seed, mode });

// 手札・手番を決める（知っていることと、飛び出した札は消す）
export function setup(game, { hands, turn }) {
    hands.forEach((hand, seat) => { game.players[seat].hand = [...hand]; });
    game.players.forEach(p => game.players.forEach((_, v) => {
        game.known[v][p.id] = p.hand.map(() => null);
        game.loose[v][p.id] = [];
    }));
    game.raised = game.players.map(() => null);
    game.finished = [];
    game.phase = 'play';
    game.turn = turn;
}

export const draw = (game, index) => game.applyCommand(game.turn, { type: 'draw', index });
export const identity = (game, seat) => game.players[seat].hand.map((_, i) => i);

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, raised: game.raised, dirty: game.dirty, finished: game.finished,
    loser: game.loser, winners: game.winners, hidden: game.hidden, discards: game.discards, habits: game.habits,
    known: game.known, loose: game.loose, logs: game.logs, events: game.events, commands: game.commands
});
