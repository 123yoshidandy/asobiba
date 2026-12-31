// CPU どうしの対戦で、強さの差を測る。席は交代しながら数える
// 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [盤の大きさ] [障害物]
import { fileURLToPath } from 'node:url';
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel } from '../public/js/cpu-player.js';

// scripts/cpu-strength.mjs が使う。1局ごとに席を入れ替える
export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { winsA: 0, winsB: 0, draws: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const levels = swap ? [b, a] : [a, b];
        const game = new Game(levels.map((cpuLevel, k) => ({ name: `CPU${k + 1}`, isCPU: true, cpuLevel })), { seed, size: 'standard', obstacles: 'none', wins: 1 });
        for (let step = 0; step < 5000 && !game.isOver(); step++) runCpuStep(game);
        if (!game.isOver()) { r.stuck++; continue; }
        const winner = game.winners.length !== 1 ? null : game.winners[0];
        if (winner === null) r.draws++;
        else if ((winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const [games = '50', a = 'strong', b = 'normal', size = 'standard', obstacles = 'none'] = process.argv.slice(2);
    const score = { a: 0, b: 0, draw: 0 };
    for (let i = 0; i < Number(games); i++) {
        const swap = i % 2 === 1;
        const levels = [a, b].map(normalizeLevel);
        if (swap) levels.reverse();
        const game = new Game(levels.map((cpuLevel, k) => ({ name: `CPU${k + 1}`, isCPU: true, cpuLevel })), { seed: 1000 + i, size, obstacles, wins: 1 });
        for (let step = 0; step < 5000 && !game.isOver(); step++) runCpuStep(game);
        if (!game.isOver()) throw new Error(`${i} 局目が終わりません`);
        if (game.winners.length !== 1) score.draw++;
        else score[(game.winners[0] === 0) !== swap ? 'a' : 'b']++;
    }
    console.log(`${a} ${score.a} 勝、${b} ${score.b} 勝、引き分け ${score.draw}（${games} 局）`);
}
