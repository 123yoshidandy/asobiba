/**
 * CPU 同士を対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [盤の大きさ]（random は合法手から無作為）
 * 最初の4手はシード付きの乱数で打ち、同じ出だしを先後を入れ替えて2回打つ
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

export function playMatch({ levels, seed, size = 5, opening = 4 }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { size });
    const random = createRandom(seed);
    const any = () => {
        const list = game.legal();
        game.applyCommand(game.current, list[Math.floor(random() * list.length)]);
    };
    while (!game.isOver() && game.ply < opening) any();
    let maxMs = 0;
    while (!game.isOver()) {
        if (levels[game.current] === 'random') { any(); continue; }
        const started = performance.now();
        if (!runCpuStep(game)) break;
        maxMs = Math.max(maxMs, performance.now() - started);
    }
    return { game, maxMs };
}

// seedBase は開始番号（1なら最初から）。続きの番号を渡すと、その先の対局を打つ
export function runMatches({ games, a, b, size = 5, budgetMs = Infinity, seedBase = 1 }) {
    const r = { played: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, maxMs: 0, plies: 0 };
    const begin = performance.now();
    for (let i = 0; i < games && performance.now() - begin < budgetMs; i++) {
        const k = seedBase - 1 + i;
        const swap = k % 2 === 1;
        const { game, maxMs } = playMatch({ levels: swap ? [b, a] : [a, b], seed: 100 + Math.floor(k / 2), size });
        r.played++;
        r.plies += game.ply;
        r.maxMs = Math.max(r.maxMs, maxMs);
        if (!game.isOver()) r.stuck++;
        else if (game.winner === null) r.draws++;
        else if ((game.winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const [games = 40, a = 'strong', b = 'normal', size = 5] = process.argv.slice(2);
    console.log(runMatches({ games: Number(games), a, b, size: Number(size), budgetMs: Number(process.env.BUDGET_MS ?? Infinity) }));
}
