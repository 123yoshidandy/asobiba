// CPU 同士の対戦：node scripts/cpu-match.mjs [局数] [強さA] [強さB] [場の枚数]
import { fileURLToPath } from 'node:url';
import Game from '../public/js/game.js';
import { runUntil } from '../public/js/cpu-player.js';

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const levels = swap ? [b, a] : [a, b];
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, size: 12 });
        while (!game.isOver) if (!runUntil(game, Infinity, levels)) break;
        if (!game.isOver) { r.stuck++; continue; }
        const winners = game.winners();
        const winner = winners.length > 1 ? null : winners[0];
        if (winner === null) r.draws++;
        else if ((winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [rounds = '100', a = 'strong', b = 'normal', size = '12'] = process.argv.slice(2);
    const wins = [0, 0];
    let draws = 0;
    for (let i = 0; i < Number(rounds); i++) {
        // 席の有利不利をならすため、1局ごとに席を入れ替える
        const levels = i % 2 ? [b, a] : [a, b];
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: i + 1, size: Number(size) });
        while (!game.isOver) if (!runUntil(game, Infinity, levels)) throw new Error(`進まない（${i + 1}局目）`);
        const winners = game.winners();
        if (winners.length > 1) draws += 1;
        else wins[levels[winners[0]] === a && (a !== b) ? 0 : levels[winners[0]] === b ? 1 : 0] += 1;
    }
    console.log(`${a} ${wins[0]} 勝・${b} ${wins[1]} 勝・引き分け ${draws}`);
}
