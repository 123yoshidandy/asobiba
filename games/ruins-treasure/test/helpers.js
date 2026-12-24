import Game from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 3, seed = 1) => new Game(players(n), { seed });

export const treasure = (value) => ({ type: 'treasure', value });
export const hazard = (kind) => ({ type: 'hazard', kind });

// 次にめくる札を順に決める（山札は末尾が一番上）
export const stack = (game, ...cards) => { game.deck.push(...[...cards].reverse()); };

// 中にいる人が、席の順に選ぶ（goes[席] が true なら進む）
export function choose(game, goes) {
    game.actors().forEach(seat => {
        if (!game.applyCommand(seat, { type: 'choose', go: goes[seat] ?? goes[0] })) throw new Error(game.lastError);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, deck: game.deck, path: game.path, pool: game.pool, removed: game.removed,
    round: game.round, phase: game.phase, choices: game.choices, history: game.history,
    winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});
