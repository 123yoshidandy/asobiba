/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [盤の大きさ 6|8] [knight]（最後に knight を付けると桂馬跳び）
 *   例: node scripts/cpu-match.mjs 20 strong normal 2 8
 * CPU は乱数をほとんど使わず、同じ局面なら（ほぼ）同じ手を打つ。そのままでは毎回同じ試合になるので、
 * 最初の数手（既定2手ずつ）をシード付きの乱数で打ってから CPU に任せる。試合ごとに席（先手・後手）を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

export function playMatch({ levels, seed, opening = 2, size = 8, knight = false }) {
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), { size, ...(knight ? { knight: true } : {}) });
    const random = createRandom(seed);
    const times = [[], []];
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        const m = moves[Math.floor(random() * moves.length)];
        game.applyCommand(game.current, { type: 'move', from: m.from, to: m.to });
    }
    let steps = 0;
    while (!game.isOver() && steps < 400) {
        const seat = game.current;
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

export function runMatches({ games, a, b, seedBase = 1, opening = 2, size = 8, knight = false }) {
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, seatWins: [0, 0], timesA: [], timesB: [] };
    for (let i = 0; i < games; i++) {
        const flip = i % 2 === 1;
        const { game, times } = playMatch({ levels: flip ? [b, a] : [a, b], seed: seedBase + Math.floor(i / 2), opening, size, knight });
        r.timesA.push(...times[flip ? 1 : 0]);
        r.timesB.push(...times[flip ? 0 : 1]);
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        r.seatWins[game.winner]++;
        if ((game.winner === 0) !== flip) r.winsA++;
        else r.winsB++;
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
    const size = Number(process.argv[6] ?? 8);
    const knight = process.argv[7] === 'knight';
    const r = runMatches({ games, a, b, opening, size, knight });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、最初の${opening}手はランダム、${size}×${size}${knight ? '、桂馬跳び' : ''}）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}（引き分けはない）`);
    console.log(`席ごと：先手 ${pct(r.seatWins[0])}・後手 ${pct(r.seatWins[1])}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
