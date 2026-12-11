import Game, { sortTiles, chainOf, MEXICAN } from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export const players = (count = 4, cpu = false) => Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
export const makeGame = (seed = 1, options = {}, count = 4) => new Game(players(count), { seed, ...options });

// 場面を作る。trains：列の id（席の番号か 'M'）→ 牌の id の並び。markers：目印のある列の id
// 手札・手番・山札・開いているダブルも決められる（決めなければそのまま）
export function setup(game, { trains = {}, markers = [], hands, turn, openDouble = null, boneyard } = {}) {
    game.trains.forEach(train => {
        const tiles = trains[train.id] ?? [];
        train.tiles = chainOf(tiles, game.engine);
        train.end = train.tiles.length ? train.tiles.at(-1).b : game.engine;
        train.marker = markers.includes(train.id);
    });
    if (hands) hands.forEach((hand, seat) => { game.players[seat].hand = sortTiles(hand); });
    if (boneyard) game.boneyard = [...boneyard];
    game.openDouble = openDouble;
    if (turn !== undefined) game.turn = turn;
}

// 全員を CPU として、終わりまで進める（levels は席ごとの強さ）
export function playToEnd(game, levels = []) {
    game.players.forEach(p => { p.isCPU = true; });
    for (let i = 0; i < 6000 && !game.isOver(); i++) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[levels[seat] ?? 'normal'])) throw new Error('進まなくなった');
    }
    return game;
}

export { MEXICAN };

// CPU かどうかは、再現に関係しない（イベントに残る CPU の印は比べない）
export const snapshot = (game) => JSON.stringify({
    players: game.players, phase: game.phase, round: game.round, trains: game.trains, boneyard: game.boneyard, turn: game.turn,
    openDouble: game.openDouble, reason: game.reason, history: game.history,
    winners: game.winners, result: game.result, logs: game.logs, events: game.events, commands: game.commands
}).replace(/"isCPU":(true|false)/g, '"isCPU":_');
