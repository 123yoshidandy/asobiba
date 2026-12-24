/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [square]
 *   例: node scripts/cpu-match.mjs 100 strong normal
 * CPU は同じ局面なら同じ手を打つので、最初の4操作（2回渡して2回置く）をシード付きの乱数で打ってから任せる。
 * 同じ開き方を、席（先手・後手）を入れ替えて2回ずつ打つ
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

const MAX_STEPS = 40;

function randomOpening(game, random, plies) {
    while (!game.isOver() && game.ply < plies) {
        const { places, pieces } = game.legal();
        const list = places.length ? places.map(to => ({ type: 'place', to })) : pieces.map(piece => ({ type: 'give', piece }));
        game.applyCommand(game.current, list[Math.floor(random() * list.length)]);
    }
}

export function playMatch({ levels, seed, opening = 4, square = false }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { square });
    randomOpening(game, createRandom(seed), opening);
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

export function runMatches({ games, a, b, seedBase = 1, opening = 4, square = false }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, times: [] };
    for (let i = 0; i < games; i++) {
        const swap = i % 2 === 1; // swap のとき、B が席0（先手）
        const { game, times } = playMatch({ levels: swap ? [b, a] : [a, b], seed: seedBase + Math.floor(i / 2), opening, square });
        r.times.push(...times[swap ? 1 : 0]);
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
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
    const square = process.argv[5] === 'square';
    const r = runMatches({ games, a, b, square });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}）終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・引き分け ${pct(r.draws)}`);
    const sorted = [...r.times].sort((x, y) => x - y);
    console.log(`${a} の1手：99% ${sorted[Math.floor(sorted.length * 0.99)]?.toFixed(0)}ms・最長 ${sorted.at(-1)?.toFixed(0)}ms`);
}
