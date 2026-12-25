/**
 * CPU 同士の対戦で強さを比べる（席を入れ替えながら）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB]
 */
import Game from '../public/js/game.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

export function playMatch({ levels, seed }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true })), { seed });
    while (!game.isOver()) {
        if (!runCpuStep(game, PROFILES[levels[game.current]])) break;
    }
    return game;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 4);
    const a = process.argv[3] ?? 'strong';
    const b = process.argv[4] ?? 'normal';
    let wins = 0;
    for (let i = 0; i < games; i++) {
        const flip = i % 2 === 1;
        const game = playMatch({ levels: flip ? [b, a] : [a, b], seed: 1 + i });
        if (game.winner !== null && (game.winner === 0) !== flip) wins++;
        console.log(`${game.state.shots}打 勝ち ${game.state.result.winners}`);
    }
    console.log(`${a} 対 ${b}：${a} の勝ち ${wins}/${games}`);
}
