/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす番数]
 *   例: node scripts/cpu-match.mjs 100 strong normal 2
 * 先手（白）が有利になりやすいので、試合ごとに A と B の先後を入れ替える（偶数番は A が白）。
 * CPU は乱数をほとんど使わず、同じ局面なら同じ手を打つ。そのままでは毎回同じ試合になるので、
 * 最初の数番（既定2番ずつ）をシード付きの乱数で打ってから CPU に任せる
 * 勝ち点は、勝ち 1・引き分け 0.5・負け 0 で数える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

// aWhite：A が白か
export function playMatch({ a, b, aWhite, seed, opening = 2 }) {
    const levels = aWhite ? [a, b] : [b, a];
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { firstSeat: 0 });
    const random = createRandom(seed);
    const times = { a: [], b: [] };
    while (!game.isOver() && game.ply < opening * 2) {
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to, kind: m.kind });
        // 連続して取れるときは、半々で続ける
        while (!game.isOver() && game.canStop()) {
            if (random() < 0.5) {
                game.applyCommand(game.current, { type: 'stop' });
            } else {
                const next = game.moves();
                const n = next[Math.floor(random() * next.length)];
                game.applyCommand(game.current, { type: 'move', from: n.from, to: n.to, kind: n.kind });
            }
        }
    }
    let steps = 0;
    while (!game.isOver() && steps < 4000) {
        const isA = (game.current === 0) === aWhite;
        const started = performance.now();
        if (!runCpuStep(game)) break;
        times[isA ? 'a' : 'b'].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 2 }) {
    const r = { finished: 0, stuck: 0, draws: 0, winsA: 0, winsB: 0, asWhite: { games: 0, winsA: 0, draws: 0 }, asBlack: { games: 0, winsA: 0, draws: 0 }, sideWins: { white: 0, black: 0 }, timesA: [], timesB: [], plies: [] };
    for (let i = 0; i < games; i++) {
        const aWhite = i % 2 === 0;
        const { game, times } = playMatch({ a, b, aWhite, seed: seedBase + Math.floor(i / 2), opening });
        r.timesA.push(...times.a);
        r.timesB.push(...times.b);
        if (!game.isOver()) { r.stuck++; continue; }
        r.finished++;
        r.plies.push(game.ply);
        const bucket = aWhite ? r.asWhite : r.asBlack;
        bucket.games++;
        if (game.winner === null) { r.draws++; bucket.draws++; continue; }
        r.sideWins[game.winner === game.whiteSeat ? 'white' : 'black']++;
        const aSeat = aWhite ? 0 : 1;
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
    const opening = Number(process.argv[5] ?? 2);
    const r = runMatches({ games, a, b, opening });
    const pct = (v, of = r.finished) => `${(v / Math.max(1, of) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、先後は交代、最初の${opening}番ずつはランダム）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・引き分け ${r.draws}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・勝ち点率（引き分けは半分）${pct(r.winsA + r.draws / 2)}`);
    console.log(`${a} が白のとき：勝ち ${r.asWhite.winsA}/${r.asWhite.games}（引き分け ${r.asWhite.draws}）`);
    console.log(`${a} が黒のとき：勝ち ${r.asBlack.winsA}/${r.asBlack.games}（引き分け ${r.asBlack.draws}）`);
    console.log(`先後ごと：白 ${r.sideWins.white}勝・黒 ${r.sideWins.black}勝`);
    console.log(`平均の番数 ${(r.plies.reduce((s, v) => s + v, 0) / Math.max(1, r.plies.length)).toFixed(0)}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
