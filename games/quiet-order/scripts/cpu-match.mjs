/**
 * CPU だけの卓で遊ばせて、成功率と、1回の試合のミスの数を数える（時間は、待ちが短い順として扱う）
 * 使い方: node scripts/cpu-match.mjs [試合数] [人数] [段の数]
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ level, seed, count = 3, levels = 5 }) {
    const game = new Game(Array.from({ length: count }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true })), { seed, levels });
    for (let i = 0; i < 500 && !game.isOver(); i++) runCpuStep(game, cpuActors(game, PROFILES[level])[0]);
    return game;
}

export function runMatches({ games = 1000, level = 'normal', count = 3, levels = 5 } = {}) {
    let wins = 0;
    let mistakes = 0;
    let stuck = 0;
    for (let i = 0; i < games; i++) {
        const game = playMatch({ level, seed: 1000 + i, count, levels });
        if (!game.isOver()) stuck++;
        if (game.won) wins++;
        mistakes += game.mistakes;
    }
    return { level, count, levels, win: +(wins / games).toFixed(3), mistakes: +(mistakes / games).toFixed(2), stuck };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 1000, count = 3, levels = 5] = process.argv.slice(2);
    for (const level of ['strong', 'normal', 'easy']) console.log(runMatches({ games: Number(games), level, count: Number(count), levels: Number(levels) }));
}
