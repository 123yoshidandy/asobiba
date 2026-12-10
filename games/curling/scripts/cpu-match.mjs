/**
 * CPU 同士を多数回対戦させて、勝率・1試合の得点差・1手の考える時間を数える
 * 強さを2つ並べて2人戦にする。試合ごとに席を回す（どの強さも、先攻も後攻も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 *   例: node scripts/cpu-match.mjs 40 strong,normal
 *       node scripts/cpu-match.mjs 40 normal,easy
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';
import { THROWS_PER_END } from '../public/js/physics.js';
import { MAX_ENDS } from '../public/js/game.js';

export const MAX_STEPS = THROWS_PER_END * MAX_ENDS + 10; // これを超えたら「長引いた」として数える

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    let slowest = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuSeat(game);
        const started = Date.now();
        if (seat === null || !runCpuStep(game, PROFILES[profiles[seat]], seat)) break; // 進まなかった
        slowest = Math.max(slowest, Date.now() - started);
        steps++;
    }
    return { game, steps, slowest };
}

export function runMatches({ games, profiles, seedBase = 1 }) {
    const n = profiles.length;
    // wins[i]：profiles[i] の勝ち数、points[i]：profiles[i] の合計得点、draws：引き分け
    const result = { wins: profiles.map(() => 0), points: profiles.map(() => 0), draws: 0, long: 0, stuck: 0, slowest: 0, finished: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, steps, slowest } = playMatch({ profiles: seated, seed: seedBase + i });
        result.slowest = Math.max(result.slowest, slowest);
        if (!game.isOver()) {
            if (steps >= MAX_STEPS) result.long++;
            else result.stuck++;
            continue;
        }
        result.finished++;
        game.state.totals.forEach((total, seat) => { result.points[(seat + shift) % n] += total; });
        if (game.winner === null) result.draws++;
        else result.wins[(game.winner + shift) % n]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length !== 2 || profiles.some(p => !PROFILES[p])) throw new Error('強さを2つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const avg = (total) => (total / Math.max(1, r.finished)).toFixed(2);
    console.log(`${games}試合（${profiles.join(' 対 ')}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p} ${r.wins[i]}勝（1試合の平均得点 ${avg(r.points[i])}）`).join('・') + `・引き分け ${r.draws}・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`得点差の平均（${profiles[0]} − ${profiles[1]}）${((r.points[0] - r.points[1]) / Math.max(1, r.finished)).toFixed(2)}・1手の考える時間の最長 ${r.slowest}ms`);
}
