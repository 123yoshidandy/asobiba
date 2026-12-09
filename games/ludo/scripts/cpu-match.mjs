/**
 * CPU 同士を多数回対戦させて、勝率・手数・1手の考える時間を数える
 * 強さを並べて 2〜4 人戦にする。試合ごとに席を回す（どの強さも、先手も後手も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ,…]
 *   例: node scripts/cpu-match.mjs 300 strong,normal
 *       node scripts/cpu-match.mjs 100 strong,normal,normal,normal
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';

export const MAX_STEPS = 6000; // これを超えたら「長引いた」として数える（ふつうは 600 手ほど）

export function playMatch({ profiles, seed, options = {} }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, ...options });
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

export function runMatches({ games, profiles, seedBase = 1, options = {} }) {
    const n = profiles.length;
    // wins[i]：profiles[i] の勝ち数
    const result = { wins: profiles.map(() => 0), long: 0, stuck: 0, slowest: 0, firstWins: 0, finished: 0, steps: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, steps, slowest } = playMatch({ profiles: seated, seed: seedBase + i, options });
        result.slowest = Math.max(result.slowest, slowest);
        if (!game.isOver()) {
            if (steps >= MAX_STEPS) result.long++;
            else result.stuck++;
            continue;
        }
        result.finished++;
        result.steps += steps;
        const w = game.winner;
        if (w === game.first) result.firstWins++;
        result.wins[(w + shift) % n]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length < 2 || profiles.length > 4 || profiles.some(p => !PROFILES[p])) throw new Error('強さを2〜4つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles });
    console.log(`${games}試合（${profiles.join(' 対 ')}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p}${i} ${r.wins[i]}勝`).join('・') + `・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`最初に振る人の勝ち ${r.firstWins}/${r.finished}・平均 ${Math.round(r.steps / Math.max(1, r.finished))}手・1手の考える時間の最長 ${r.slowest}ms`);
}
