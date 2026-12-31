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

// scripts/cpu-strength.mjs が使う。levels の強さを、局ごとに席を回して座らせる。wins は levels の順
export function runMatches({ games, levels, count = levels.length, seedBase = 1 }) {
    const r = { wins: Array(count).fill(0), draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const seated = Array.from({ length: count }, (_, seat) => levels[(seat + seed) % count]);
        const game = playMatch({ count, levels: seated, seed: seed * 7919 });
        if (!game.isOver()) r.stuck++;
        else if (game.winner === null) r.draws++;
        else r.wins[(game.winner + seed) % count]++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 60);
    const first = process.argv[3] ?? 'strong';
    const rest = process.argv[4] ?? 'normal';
    for (let count = MIN_PLAYERS; count <= MAX_PLAYERS; count++) {
        console.log(`${count}人（${first} 1人・ほかは ${rest}）：${(winRate({ games, count, first, rest }) * 100).toFixed(0)}%（公平なら ${(100 / count).toFixed(0)}%）`);
    }
}
