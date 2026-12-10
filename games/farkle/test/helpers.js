import Game from '../public/js/game.js';

export const players = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (n = 2, seed = 1, options = {}) => new Game(players(n), { seed, ...options });

// 手番の人が振ったことにして、出目を決める（得点になる目を選ぶ段階にする）
export function setDice(game, dice, { turnPoints = game.turnPoints, held = game.held } = {}) {
    game.dice = [...dice];
    game.phase = 'choose';
    game.turnPoints = turnPoints;
    game.held = [...held];
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, dice: game.dice, held: game.held, turnPoints: game.turnPoints, turn: game.turn, round: game.round,
    phase: game.phase, finalSeat: game.finalSeat, winners: game.winners, logs: game.logs, events: game.events, commands: game.commands
});

// 最初に振ったときにファークルになるシード（席0の最初の手番）
export function farkleSeed() {
    for (let seed = 1; seed < 2000; seed++) {
        const game = makeGame(2, seed);
        game.applyCommand(0, { type: 'roll' });
        if (game.phase === 'farkle') return seed;
    }
    throw new Error('ファークルになるシードが見つかりません');
}
