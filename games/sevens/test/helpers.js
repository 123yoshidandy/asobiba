import Game, { SUITS, sortCards } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 4) => new Game(players(count), { seed, ...options });
export const SEVENS = SUITS.map(s => '7' + s);

// 場・手札・手番・パスの回数を決める（決めなかった席の手札は空にしない）
export function setup(game, { table, hands, turn, passes }) {
    if (table) game.table = [...table];
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortCards(hand); });
    if (passes) passes.forEach((n, seat) => { game.players[seat].passes = n; });
    if (turn !== undefined) game.turn = turn;
}

// 全員を CPU として、終わりまで進める（levels は席ごとの強さ）
export function playToEnd(game, levels = []) {
    game.players.forEach(p => { p.isCPU = true; });
    for (let i = 0; i < 2000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[levels[seat] ?? 'normal'])) throw new Error('進まなくなった');
    }
    return game;
}

export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, table: game.table, turn: game.turn, jokerAt: game.jokerAt,
    winners: game.winners, result: game.result, logs: game.logs, events: game.events, commands: game.commands
});
