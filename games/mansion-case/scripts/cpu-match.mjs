/**
 * CPU 同士を対戦させて、強さを測る（1人だけ first の強さ、残りは rest。席は回す）
 * 使い方: node scripts/cpu-match.mjs [試合数] [first] [rest]
 */

import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

export function playMatch({ count, levels, seed }) {
    const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `P${i + 1}`, isCPU: true })), { seed });
    for (let step = 0; step < 2000 && !game.isOver(); step++) {
        const seat = game.actors()[0];
        if (!runCpuStep(game, seat, levels[seat])) break;
    }
    return game;
}

export function winRate({ games, count, first, rest, seedBase = 1 }) {
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const at = i % count;
        const levels = Array.from({ length: count }, (_, seat) => (seat === at ? first : rest));
        if (playMatch({ count, levels, seed: (seedBase + i) * 7919 }).winner === at) wins++;
    }
    return wins / games;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 60);
    const first = process.argv[3] ?? 'strong';
    const rest = process.argv[4] ?? 'normal';
    for (let count = MIN_PLAYERS; count <= MAX_PLAYERS; count++) {
        console.log(`${count}人（${first} 1人・ほかは ${rest}）：${(winRate({ games, count, first, rest }) * 100).toFixed(0)}%（公平なら ${(100 / count).toFixed(0)}%）`);
    }
}
