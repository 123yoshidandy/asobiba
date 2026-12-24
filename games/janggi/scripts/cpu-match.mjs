/**
 * CPU 同士を多数回対戦させて、勝率と手数・1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数]
 * 同じ局面ならほぼ同じ手を打つので、最初の数手をシード付きの乱数で打ってから CPU に任せる。2試合ごとに席を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const STEP_LIMIT = 4000;

export function playMatch({ levels, seed, opening = 4 }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })));
    const random = createRandom(seed);
    const pick = (list) => list[Math.floor(random() * list.length)];
    while (game.phase === 'setup') game.applyCommand(game.current, { type: 'setup', formation: pick([0, 1, 2, 3]) });
    while (!game.isOver() && game.ply < opening) {
        const m = pick(game.moves());
        game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
    }
    const times = [[], []];
    let steps = 0;
    while (!game.isOver() && steps++ < STEP_LIMIT) {
        const seat = game.current;
        const started = performance.now();
        if (!runCpuStep(game)) break;
        times[seat].push(performance.now() - started);
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 4 }) {
    const r = { finished: 0, winsA: 0, winsB: 0, plies: [], reasons: {}, timesA: [], timesB: [] };
    for (let i = 0; i < games; i++) {
        const flip = i % 2 === 1;
        const { game, times } = playMatch({ levels: flip ? [b, a] : [a, b], seed: seedBase + Math.floor(i / 2), opening });
        r.timesA.push(...times[flip ? 1 : 0]);
        r.timesB.push(...times[flip ? 0 : 1]);
        if (!game.isOver()) continue;
        r.finished++;
        r.plies.push(game.ply);
        r.reasons[game.endReason] = (r.reasons[game.endReason] ?? 0) + 1;
        if ((game.winner === 0) !== flip) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 10);
    const a = process.argv[3] ?? 'normal';
    const b = process.argv[4] ?? 'easy';
    const r = runMatches({ games, a, b, opening: Number(process.argv[5] ?? 4) });
    const avg = (list) => (list.length ? (list.reduce((s, v) => s + v, 0) / list.length).toFixed(1) : '-');
    console.log(`${games}試合（${a} 対 ${b}）：終わった ${r.finished}、${a} ${r.winsA}勝・${b} ${r.winsB}勝`);
    console.log(`手数の平均 ${avg(r.plies)}・終わり方 ${JSON.stringify(r.reasons)}`);
    console.log(`1手の平均：${a} ${avg(r.timesA)}ms（最長 ${Math.max(0, ...r.timesA).toFixed(0)}）／${b} ${avg(r.timesB)}ms`);
}
