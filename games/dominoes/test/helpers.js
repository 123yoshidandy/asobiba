import Game, { sortTiles, orient } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 4) => new Game(players(count), { seed, ...options });

// 列：[a, b]（左側の目、右側の目）の並びから、場の列を作る
export const line = (...pairs) => pairs.map(([a, b]) => ({ tile: a <= b ? `${a}${b}` : `${b}${a}`, a, b }));

// 場・手札・手番を決める（開始時の最初の牌の決まりはなくす）
export function setup(game, { table, hands, turn, opener }) {
    if (table) game.table = table.map(entry => ({ ...entry }));
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortTiles(hand); });
    if (opener !== undefined) game.opener = opener;
    if (table && table.length > 0) game.opener = null;
    if (turn !== undefined) game.turn = turn;
}

// 全員を CPU として、終わりまで進める（levels は席ごとの強さ）
export function playToEnd(game, levels = []) {
    game.players.forEach(p => { p.isCPU = true; });
    for (let i = 0; i < 200 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[levels[seat] ?? 'normal'])) throw new Error('進まなくなった');
    }
    return game;
}

// 列の左右に tile を出す手（出せなければ null）
export const moveOn = (game, tile, side) => (orient(game.table, tile, side) ? { type: 'play', tile, side } : null);

// CPU かどうかは、再現に関係しない（イベントに残る CPU の印は比べない）
export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, table: game.table, turn: game.turn, reason: game.reason,
    winners: game.winners, result: game.result, logs: game.logs, events: game.events, commands: game.commands
}).replace(/"isCPU":(true|false)/g, '"isCPU":_');
