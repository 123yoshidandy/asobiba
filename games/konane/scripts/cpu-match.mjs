/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [盤の一辺 6|8]
 *   例: node scripts/cpu-match.mjs 20 strong normal 6 6
 * 黒が有利かもしれないので、試合ごとに A と B の黒・白を入れ替える（偶数番は A が黒）。
 * CPU は乱数をほとんど使わず、同じ局面なら（ほぼ）同じ手を打つので、最初の数手（既定6手。取り除く2手を含む）をシード付きの乱数で打ってから CPU に任せる
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// aFirst：A が黒か
export function playMatch({ a, b, aFirst, seed, opening = 6, size = 6 }) {
    // 席0 を黒にして、A が黒なら A を席0 に置く
    const levels = aFirst ? [a, b] : [b, a];
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { size, firstSeat: 0 });
    const random = createRandom(seed);
    const times = { a: [], b: [] };
    while (!game.isOver() && game.ply < opening) {
        const options = game.phase === 'play' ? game.moves() : game.removable();
        const m = options[Math.floor(random() * options.length)];
        game.applyCommand(game.current, game.phase === 'play' ? { type: 'move', from: m.from, to: m.to } : { type: 'remove', sq: m });
    }
    let steps = 0;
    while (!game.isOver() && steps < 400) {
        const seat = game.current;
        const isA = (seat === 0) === aFirst;
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[isA ? 'a' : 'b'].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 6, size = 6 }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, asFirst: { games: 0, winsA: 0 }, asSecond: { games: 0, winsA: 0 }, firstWins: 0, secondWins: 0, timesA: [], timesB: [], plies: [] };
    for (let i = 0; i < games; i++) {
        const aFirst = i % 2 === 0;
        const { game, times } = playMatch({ a, b, aFirst, seed: seedBase + Math.floor(i / 2), opening, size });
        r.timesA.push(...times.a);
        r.timesB.push(...times.b);
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        r.plies.push(game.ply);
        const bucket = aFirst ? r.asFirst : r.asSecond;
        bucket.games++;
        r[game.winner === game.firstSeat ? 'firstWins' : 'secondWins']++;
        const aSeat = aFirst ? 0 : 1;
        if (game.winner === aSeat) {
            r.winsA++;
            bucket.winsA++;
        } else r.winsB++;
    }
    return r;
}

const timeText = (list) => {
    if (!list.length) return '-';
    const sorted = [...list].sort((x, y) => x - y);
    const avg = list.reduce((s, v) => s + v, 0) / list.length;
    return `平均 ${avg.toFixed(1)}ms・99% ${sorted[Math.floor(sorted.length * 0.99)].toFixed(0)}ms・最長 ${sorted.at(-1).toFixed(0)}ms`;
};

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 20);
    const a = process.argv[3] ?? 'normal';
    const b = process.argv[4] ?? 'easy';
    const opening = Number(process.argv[5] ?? 6);
    const size = Number(process.argv[6] ?? 6);
    const r = runMatches({ games, a, b, opening, size });
    const pct = (v, of = r.finished) => `${(v / Math.max(1, of) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、黒・白は交代、最初の${opening}手はランダム、${size}×${size}）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}`);
    console.log(`${a} が黒のとき：勝ち ${r.asFirst.winsA}/${r.asFirst.games}`);
    console.log(`${a} が白のとき：勝ち ${r.asSecond.winsA}/${r.asSecond.games}`);
    console.log(`黒の勝ち ${r.firstWins}・白の勝ち ${r.secondWins}`);
    console.log(`平均の手数 ${(r.plies.reduce((s, v) => s + v, 0) / Math.max(1, r.plies.length)).toFixed(0)}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
