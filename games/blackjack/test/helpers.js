import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 3) => new Game(players(count), { seed, ...options });

// 次に引かれる札を決める（シューの最後から引く）。cards の先頭が最初に出る
export function stack(game, cards) {
    game.shoe.push(...[...cards].reverse());
}

// 全席がベットして、配る（決めた札で）。cards は配る順（席0・席1・…・ディーラーの見せ札、2巡目も同じ順で伏せ札）と、そのあと引く札
export function dealWith(game, cards, bet = 100) {
    stack(game, cards);
    game.players.forEach((_, seat) => {
        if (game.legalFor(seat).bet) game.applyCommand(seat, { type: 'bet', amount: bet });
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
    players: game.players, phase: game.phase, dealer: game.dealer, round: game.round, shoe: game.shoe,
    winners: game.winners, result: game.result, logs: game.logs, commands: game.commands
});
