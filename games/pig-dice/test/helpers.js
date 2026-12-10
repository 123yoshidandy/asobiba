import Game from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 2, seed = 1, options = {}) => new Game(players(n), { seed, ...options });

export const snapshot = (game) => JSON.stringify({
    players: game.players, turn: game.turn, round: game.round, turnPoints: game.turnPoints, chips: game.chips, lastRoll: game.lastRoll,
    phase: game.phase, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});

// 席0の最初の振りが「1」（バスト）になるシード
export function bustSeed(options = {}) {
    for (let seed = 1; seed < 2000; seed++) {
        const game = makeGame(2, seed, options);
        game.applyCommand(0, { type: 'roll' });
        if (game.lastRoll.kind === 'bust') return seed;
    }
    throw new Error('バストになるシードが見つかりません');
}

// 振り方を指定して進める：dice の列を、次の振りの出目として使う（乱数を差し替える）
export function rigDice(game, faces) {
    const queue = [...faces];
    game.random = () => {
        const face = queue.shift();
        if (face === undefined) throw new Error('出目が足りません');
        return (face - 1) / 6 + 0.01;
    };
}
