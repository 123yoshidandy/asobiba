import Game, { OUT_RATE } from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 2, seed = 1, options = {}) => new Game(players(n), { seed, ...options });

// 乱数を決めた振りに差し替える：throws は [[d1, d2, d3], ...] か、[d1, d2, d3, 'out']（お椀から出る）。使い切ったら、元の乱数に戻る
export function rig(game, throws) {
    const original = game.random;
    const queue = [];
    throws.forEach(([a, b, c, flag]) => {
        queue.push((a - 0.5) / 6, (b - 0.5) / 6, (c - 0.5) / 6, flag === 'out' ? OUT_RATE / 2 : 0.5);
    });
    game.random = () => (queue.length ? queue.shift() : original());
}

// 全員が賭ける（bets：席 → 賭け点。省くと 100点）
export function betAll(game, bets = {}) {
    game.actors().forEach(seat => {
        if (!game.applyCommand(seat, { type: 'bet', amount: bets[seat] ?? 100 })) throw new Error(game.lastError);
    });
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, round: game.round, parent: game.parent, phase: game.phase, bets: game.bets, hands: game.hands, doubled: game.doubled,
    roller: game.roller, rolls: game.rolls, current: game.current, last: game.last, summary: game.summary, winners: game.winners,
    logs: game.logs, events: game.events, commands: game.commands
});
