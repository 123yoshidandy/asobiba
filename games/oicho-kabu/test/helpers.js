import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 3, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 3) => new Game(players(count), { seed, ...options });

// 1ラウンド目を、決めた札で配り直す。cards は配る順（席0・席1・…の1枚目、続けて2枚目）と、そのあと引く札
export function rig(game, cards) {
    game.deck.push(...[...cards].reverse());
    game.round = 0;
    game.commands = [];
    game.startRound();
    return game;
}

export const rigged = (cards, count = 3, options = {}) => rig(makeGame(1, options, count), cards);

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
    players: game.players, phase: game.phase, round: game.round, parent: game.parent, deck: game.deck, seen: game.seen,
    winners: game.winners, result: game.result, logs: game.logs, commands: game.commands
});
