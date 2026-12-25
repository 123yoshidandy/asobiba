/**
 * CPU 同士を多数回対戦させて、勝率と1手の時間を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さA] [強さB] [ばらす手数] [xl]
 *   xl：4人の盤（A が1人、B が3人。A の席は順に替える）
 *   例: node scripts/cpu-match.mjs 20 strong normal 2
 * CPU は乱数をほとんど使わず、同じ局面なら（ほぼ）同じ手を打つ。そのままでは毎回同じ試合になるので、
 * 最初の数手（既定2手）をシード付きの乱数で打ってから CPU に任せる。試合ごとに席（先手・後手）を入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

export function playMatch({ levels, seed, opening = 2 }) {
    const xl = levels.length === 4;
    const game = new Game(levels.map((level, i) => ({ name: `${level}${i}`, isCPU: true, cpuLevel: level })), xl ? { xl } : {});
    const random = createRandom(seed);
    const times = levels.map(() => []);
    while (!game.isOver() && game.ply < opening) {
        const moves = game.moves();
        game.applyCommand(game.current, { type: 'move', sq: moves[Math.floor(random() * moves.length)], quad: Math.floor(random() * (xl ? 9 : 4)), dir: random() < 0.5 ? 'cw' : 'ccw' });
    }
    let steps = 0;
    while (!game.isOver() && steps < game.board.length) {
        const seat = game.current;
        const started = performance.now();
        if (!runCpuStep(game)) break; // 進まなかった
        times[seat].push(performance.now() - started);
        steps++;
    }
    return { game, times };
}

// xl は4人の盤。A が1人、B が3人で、A の席を順に替える
export function runMatches({ games, a, b, seedBase = 1, opening = 2, xl = false }) {
    const seats = xl ? 4 : 2;
    const r = { finished: 0, stuck: 0, winsA: 0, winsB: 0, draws: 0, seatWins: Array(seats).fill(0), timesA: [], timesB: [] };
    for (let i = 0; i < games; i++) {
        const at = i % seats;
        const levels = Array.from({ length: seats }, (_, seat) => (seat === at ? a : b));
        if (!xl && at === 1) levels.splice(0, 2, b, a);
        const { game, times } = playMatch({ levels, seed: seedBase + Math.floor(i / seats), opening });
        times.forEach((list, seat) => (seat === at ? r.timesA : r.timesB).push(...list));
        if (!game.isOver()) {
            r.stuck++;
            continue;
        }
        r.finished++;
        if (game.draw) {
            r.draws++;
            continue;
        }
        const winners = game.winningSeats();
        winners.forEach(seat => { r.seatWins[seat]++; });
        if (winners.includes(at)) r.winsA++;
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
    const xl = process.argv[6] === 'xl';
    const r = runMatches({ games, a, b, opening, xl });
    const pct = (v) => `${(v / Math.max(1, r.finished) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${a} 対 ${b}、最初の${opening}手はランダム）`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`${a} の勝ち ${pct(r.winsA)}・${b} の勝ち ${pct(r.winsB)}・引き分け ${pct(r.draws)}`);
    console.log(`席ごと：${r.seatWins.map((v, i) => `${i + 1}番手 ${pct(v)}`).join('・')}`);
    console.log(`1手の時間：${a} ${timeText(r.timesA)}／${b} ${timeText(r.timesB)}`);
}
