/**
 * CPU 同士を対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数]
 * CPU は同じ局面なら同じ手を打つので、最初の数手をシード付きの乱数で打ってから CPU に任せる。試合ごとに先手・後手を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const MAX_STEPS = 1000;

export function playMatch({ levels, seed, opening = 4, variant }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { variant, seed });
    const random = createRandom(seed);
    while (!game.isOver() && game.ply < opening) {
        const list = game.legal();
        game.applyCommand(game.current, list[Math.floor(random() * list.length)]);
    }
    const times = [[], []];
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = game.current;
        const started = performance.now();
        if (!runCpuStep(game)) break;
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 4, variant, budgetMs = Infinity }) {
    const r = { played: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, maxA: 0, maxB: 0 };
    const begin = performance.now();
    for (let i = 0; i < games && performance.now() - begin < budgetMs; i++) {
        const swap = i % 2 === 1;
        const { game, times } = playMatch({ levels: swap ? [b, a] : [a, b], seed: seedBase + Math.floor(i / 2), opening, variant });
        r.played++;
        r.maxA = Math.max(r.maxA, ...times[swap ? 1 : 0]);
        r.maxB = Math.max(r.maxB, ...times[swap ? 0 : 1]);
        if (!game.isOver()) r.stuck++;
        else if (game.winner === null) r.draws++;
        else if ((game.winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 40, a = 'strong', b = 'normal', opening = 4, variant] = process.argv.slice(2);
    console.log(runMatches({ games: Number(games), a, b, opening: Number(opening), variant, budgetMs: Number(process.env.BUDGET_MS ?? Infinity) }));
}
