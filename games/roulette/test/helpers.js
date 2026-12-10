import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 3) => new Game(players(count), { seed, ...options });

// 次に出る目を決める（ゲームの乱数を、決めた目を返すものに替える）
export function nextNumber(game, number) {
    game.random = () => (number + 0.5) / 37;
}

// 全席が、決めた賭けでベットする（bets は席ごとの賭けか、全席同じ賭け）
export function betAll(game, bets) {
    game.players.forEach((_, seat) => {
        if (game.legalFor(seat).bet) game.applyCommand(seat, { type: 'bet', bets: Array.isArray(bets[0]) ? bets[seat] : bets });
    });
}

// 全員を CPU として、終わりまで進める（levels は席ごとの強さ）
export function playToEnd(game, levels = []) {
    game.players.forEach(p => { p.isCPU = true; });
    for (let i = 0; i < 20000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[levels[seat] ?? 'normal'])) throw new Error('進まなくなった');
    }
    return game;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, round: game.round, history: game.history, counts: game.counts,
    winners: game.winners, result: game.result, logs: game.logs, commands: game.commands
});
