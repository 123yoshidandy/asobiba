/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数]
 *   例: node scripts/cpu-match.mjs 20 strong normal 4
 * 非対称なゲームなので、試合ごとに A と B の陣営（ヤギ・トラ）を入れ替える（偶数番は A がヤギ）。
 * CPU は乱数をほとんど使わないので、最初の数手（既定4手）をシード付きの乱数で打ってから CPU に任せる
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// aGoat：A がヤギか
export function playMatch({ a, b, aGoat, seed, opening = 4 }) {
    const levels = aGoat ? [a, b] : [b, a];
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { firstSeat: 0 });
    const random = createRandom(seed);
    const times = { a: [], b: [] };
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        game.applyCommand(game.current, m.kind === 'place' ? { type: 'place', to: m.to } : { type: 'move', from: m.from, to: m.to });
    }
    let steps = 0;
    while (!game.isOver() && steps < 600) {
        const isA = (game.current === 0) === aGoat;
        const started = performance.now();
        if (!runCpuStep(game)) break;
        times[isA ? 'a' : 'b'].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 4 }) {
    const r = { finished: 0, stuck: 0, draws: 0, winsA: 0, winsB: 0, asGoat: { games: 0, winsA: 0, draws: 0 }, asTiger: { games: 0, winsA: 0, draws: 0 }, roleWins: { goat: 0, tiger: 0 }, timesA: [], timesB: [], plies: [] };
    for (let i = 0; i < games; i++) {
        const aGoat = i % 2 === 0;
        const { game, times } = playMatch({ a, b, aGoat, seed: seedBase + Math.floor(i / 2), opening });
        r.timesA.push(...times.a);
        r.timesB.push(...times.b);
        if (!game.isOver()) { r.stuck++; continue; }
        r.finished++;
        r.plies.push(game.ply);
        const bucket = aGoat ? r.asGoat : r.asTiger;
        bucket.games++;
        if (game.winner === null) { r.draws++; bucket.draws++; continue; }
        r.roleWins[game.winner === game.goatSeat ? 'goat' : 'tiger']++;
        const aSeat = aGoat ? 0 : 1;
        if (game.winner === aSeat) { r.winsA++; bucket.winsA++; } else r.winsB++;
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
    const opening = Number(process.argv[5] ?? 4);
    const r = runMatches({ games, a, b, opening });
    const pct = (v, of = r.finished) => `${(v / Math.max(1, of) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、陣営は交代、最初の${opening}手はランダム）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・引き分け ${r.draws}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}`);
    console.log(`${a} がヤギのとき：勝ち ${r.asGoat.winsA}/${r.asGoat.games}（引き分け ${r.asGoat.draws}）`);
    console.log(`${a} がトラのとき：勝ち ${r.asTiger.winsA}/${r.asTiger.games}（引き分け ${r.asTiger.draws}）`);
    console.log(`陣営ごと：ヤギ ${r.roleWins.goat}勝・トラ ${r.roleWins.tiger}勝`);
    console.log(`平均の手数 ${(r.plies.reduce((s, v) => s + v, 0) / Math.max(1, r.plies.length)).toFixed(0)}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
