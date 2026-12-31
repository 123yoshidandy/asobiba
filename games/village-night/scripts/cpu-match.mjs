/**
 * CPU 同士を多数回対戦させて、陣営の勝率を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [村の強さ] [狼の強さ]
 *   例: node scripts/cpu-match.mjs 1000 strong normal
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ count, village = 'normal', wolf = 'normal', seed }) {
    const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: true })), { seed });
    for (let step = 0; step < 2000 && !game.isOver(); step++) {
        const seat = game.actors()[0];
        if (!runCpuStep(game, seat, PROFILES[game.players[seat].role === 'wolf' ? wolf : village])) break;
    }
    return game;
}

// 村の勝った割合
export function villageRate({ games, count, village, wolf, seedBase = 1 }) {
    let wins = 0;
    for (let i = 0; i < games; i++) if (playMatch({ count, village, wolf, seed: (seedBase + i) * 7919 }).winner === 'village') wins++;
    return wins / games;
}

// scripts/cpu-strength.mjs が使う。7人。1局ごとに、村の側と人狼の側の強さを入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const aIsVillage = seed % 2 === 1;
        const game = playMatch({ count: 7, village: aIsVillage ? a : b, wolf: aIsVillage ? b : a, seed: seed * 7919 });
        if (!game.isOver()) r.stuck++;
        else if ((game.winner === 'village') === aIsVillage) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const village = process.argv[3] ?? 'normal';
    const wolf = process.argv[4] ?? village;
    for (let count = MIN_PLAYERS; count <= MAX_PLAYERS; count++) {
        console.log(`${count}人（村 ${village}・狼 ${wolf}）：村の勝ち ${(villageRate({ games, count, village, wolf }) * 100).toFixed(1)}%`);
    }
}
