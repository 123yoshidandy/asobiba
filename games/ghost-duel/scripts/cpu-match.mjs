/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB]
 *   例: node scripts/cpu-match.mjs 100 strong normal
 * 同じシードで、席（下側・上側）を入れ替えて2回ずつ打つ
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const MAX_STEPS = 260;

export function playMatch({ levels, seed }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { seed });
    const times = [[], []];
    for (let steps = 0; !game.isOver() && steps < MAX_STEPS; steps++) {
        const seat = game.actors()[0];
        const started = performance.now();
        if (!runCpuStep(game, seat)) break;
        times[seat].push(performance.now() - started);
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1 }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, reasons: {}, plies: 0, times: [] };
    for (let i = 0; i < games; i++) {
        const swap = i % 2 === 1;
        const { game, times } = playMatch({ levels: swap ? [b, a] : [a, b], seed: seedBase + Math.floor(i / 2) * 7919 });
        r.times.push(...times[swap ? 1 : 0]);
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        r.plies += game.ply;
        r.reasons[game.reason] = (r.reasons[game.reason] ?? 0) + 1;
        if (game.winner === null) r.draws++;
        else if ((game.winner === 0) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const a = process.argv[3] ?? 'strong';
    const b = process.argv[4] ?? 'normal';
    const r = runMatches({ games, a, b });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}）終わった ${r.finished}・進まなくなった ${r.stuck}・平均 ${(r.plies / Math.max(1, r.finished)).toFixed(0)}手`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・引き分け ${pct(r.draws)}`, r.reasons);
    console.log(`${a} の1手の最長 ${Math.max(...r.times).toFixed(0)}ms`);
}
