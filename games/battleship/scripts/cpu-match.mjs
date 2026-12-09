/**
 * CPU 同士を多数回対戦させて、勝率・撃った数・1手の考える時間を数える
 * 強さを2つ並べて2人戦にする。試合ごとに席を回す（どの強さも、先手も後手も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ] [chain]
 *   例: node scripts/cpu-match.mjs 100 strong,normal
 *       node scripts/cpu-match.mjs 100 normal,easy chain
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';
import { shotsFired } from '../public/js/rules.js';

export const MAX_STEPS = 400; // これを超えたら「長引いた」として数える（配置2＋撃つ手は、多くても 200 ほど）

export function playMatch({ profiles, seed, chain = false }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, chain });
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

export function runMatches({ games, profiles, seedBase = 1, chain = false }) {
    const n = profiles.length;
    // wins[i]：profiles[i] の勝ち数、shots[i]：profiles[i] が勝った試合で、全艦を沈めるまでに撃った数の合計
    const result = { wins: profiles.map(() => 0), shots: profiles.map(() => 0), long: 0, stuck: 0, slowest: 0, firstWins: 0, finished: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, steps, slowest } = playMatch({ profiles: seated, seed: seedBase + i, chain });
        result.slowest = Math.max(result.slowest, slowest);
        if (!game.isOver()) {
            if (steps >= MAX_STEPS) result.long++;
            else result.stuck++;
            continue;
        }
        result.finished++;
        const w = game.winner;
        if (w === game.first) result.firstWins++;
        result.wins[(w + shift) % n]++;
        result.shots[(w + shift) % n] += shotsFired(game.state, w);
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const profiles = (process.argv[3] ?? 'normal,easy').split(',');
    const chain = process.argv[4] === 'chain';
    if (profiles.length !== 2 || profiles.some(p => !PROFILES[p])) throw new Error('強さを2つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles, chain });
    const avg = (total, count) => (total / Math.max(1, count)).toFixed(1);
    console.log(`${games}試合（${profiles.join(' 対 ')}${chain ? '・命中したらもう一度' : ''}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p} ${r.wins[i]}勝（勝ったときの撃った数 平均${avg(r.shots[i], r.wins[i])}発）`).join('・') + `・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`最初に撃つ人の勝ち ${r.firstWins}/${r.finished}・1手の考える時間の最長 ${r.slowest}ms`);
}
