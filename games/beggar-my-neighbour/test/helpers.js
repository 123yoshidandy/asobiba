import Game from '../public/js/game.js';

export const players = (count = 2, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, count = 2) => new Game(players(count), { seed });

// 手札と番を決める（配り直さず、場も戻す）。手札は上から順に書く
export function setup(game, { hands, turn = 0 }) {
    game.players.forEach((player, seat) => {
        player.hand = [...(hands[seat] ?? [])];
        player.out = false;
    });
    game.pile = [];
    game.challenge = null;
    game.turn = turn;
    game.phase = 'play';
    game.seen = new Map();
    return game;
}

// 今の番の席が、n 枚めくる
export const flip = (game, n = 1) => {
    for (let i = 0; i < n; i++) {
        if (!game.applyCommand(game.turn, { type: 'play' })) throw new Error(game.lastError);
    }
};

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, turn: game.turn, pile: game.pile, challenge: game.challenge, plays: game.plays,
    seq: game.seq, lastPlay: game.lastPlay, lastTake: game.lastTake, lastOut: game.lastOut,
    winners: game.winners, draw: game.draw, reason: game.reason, logs: game.logs, commands: game.commands
});

// 終わるまで自動でめくる
export const playOut = (game, limit = 5000) => {
    for (let i = 0; i < limit && !game.isOver(); i++) game.autoStep();
    return game;
};
