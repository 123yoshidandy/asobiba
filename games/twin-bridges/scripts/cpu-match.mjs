/**
 * CPU 同士の対戦で強さを比べる（強さA の席は1つ。ほかは強さB。席は毎回ずらす）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [人数]
 */
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ levels, seed, options = {} }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true })), { ...options, seed });
    for (let i = 0; i < 3000 && !game.isOver(); i++) {
        if (!runCpuStep(game, PROFILES[levels[game.current]])) break;
    }
    return game;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const a = process.argv[3] ?? 'strong';
    const b = process.argv[4] ?? 'normal';
    const n = Number(process.argv[5] ?? 2);
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const levels = Array(n).fill(b);
        levels[i % n] = a;
        if (playMatch({ levels, seed: 1 + i }).state.result?.winners.includes(i % n)) wins++;
    }
    console.log(`${a} 1人 対 ${b} ${n - 1}人：${a} の勝ち ${wins}/${games}`);
}
