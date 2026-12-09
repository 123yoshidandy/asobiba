import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 3) => new Game(players(count), { seed, ...options });

// 次に引かれる札を決める（シューの最後から引く）。cards の先頭が最初に出る
export function stack(game, cards) {
    game.shoe.push(...[...cards].reverse());
}

// 全席がベットして、配る（決めた札で）。cards は配る順（プレイヤー・バンカー・プレイヤー・バンカー、そのあと第3カード）
// bets は、全席同じ賭け、または席ごとの配列
export function dealWith(game, cards, bets = { player: 100 }) {
    stack(game, cards);
    game.players.forEach((_, seat) => {
        if (game.legalFor(seat).bet) game.applyCommand(seat, { type: 'bet', bets: Array.isArray(bets) ? bets[seat] : bets });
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
    players: game.players, phase: game.phase, table: game.table, history: game.history, round: game.round, shoe: game.shoe,
    winners: game.winners, result: game.result, logs: game.logs, commands: game.commands
});
