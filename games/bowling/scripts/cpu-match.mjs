/**
 * CPU 同士を多数回対戦させて、得点・勝ち数・1 投の考える時間を数える
 * 強さを並べて 1〜4 人戦にする。試合ごとに席を回す（どの強さも、先に投げる側も後に投げる側も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ,…]
 *   例: node scripts/cpu-match.mjs 200 strong,normal
 *       node scripts/cpu-match.mjs 100 strong,normal,easy
 * 強さの比べ方：得点の平均（勝ち数は、同点を除いて数える）
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';

export const MAX_STEPS = 200; // これを超えたら「長引いた」として数える（2人で 40 投ほど、4人でも 84 投まで）

export function playMatch({ profiles, seed, mode }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, mode });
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

export function runMatches({ games, profiles, seedBase = 1, mode }) {
    const n = profiles.length;
    // totals[i]：profiles[i] の得点の合計、wins[i]：profiles[i] の勝ち数（同点の勝ちも数える）
    const result = {
        totals: profiles.map(() => 0), wins: profiles.map(() => 0), strikes: profiles.map(() => 0), gutters: profiles.map(() => 0),
        throws: profiles.map(() => 0), long: 0, stuck: 0, slowest: 0, finished: 0, steps: 0
    };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, steps, slowest } = playMatch({ profiles: seated, seed: seedBase + i, mode });
        result.slowest = Math.max(result.slowest, slowest);
        if (!game.isOver()) {
            if (steps >= MAX_STEPS) result.long++;
            else result.stuck++;
            continue;
        }
        result.finished++;
        result.steps += steps;
        game.state.result.totals.forEach((total, s) => { result.totals[(s + shift) % n] += total; });
        game.winners.forEach(s => { result.wins[(s + shift) % n]++; });
        for (const e of game.events) {
            if (e.type !== 'throw') continue;
            const k = (e.seat + shift) % n;
            result.throws[k]++;
            if (e.strike) result.strikes[k]++;
            if (e.gutter) result.gutters[k]++;
        }
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length < 1 || profiles.length > 4 || profiles.some(p => !PROFILES[p])) throw new Error('強さを1〜4つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles });
    console.log(`${games}試合（${profiles.join(' 対 ')}）${Math.round((Date.now() - started) / 1000)}秒`);
    const pct = (a, b) => (b ? Math.round((100 * a) / b) : 0);
    console.log(profiles.map((p, i) => `${p}${i} 平均${(r.totals[i] / Math.max(1, r.finished)).toFixed(1)}点・${r.wins[i]}勝・ストライク${pct(r.strikes[i], r.throws[i])}%・ガター${pct(r.gutters[i], r.throws[i])}%`).join('\n'));
    console.log(`終わった ${r.finished}・長引いた ${r.long}・進まなくなった ${r.stuck}・平均 ${Math.round(r.steps / Math.max(1, r.finished))}投・1投の考える時間の最長 ${r.slowest}ms`);
}
