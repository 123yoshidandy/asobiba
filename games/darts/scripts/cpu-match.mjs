/**
 * CPU 同士を多数回対戦させて、勝率・1 ラウンドの平均点・1 手の考える時間を数える
 * 強さを2つ並べて2人戦にする。試合ごとに席を回す（どの強さも、先手も後手も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ] [ゲーム] [持ち点] [dbl]
 *   ゲーム：01・countup・cricket（既定は 01）。dbl を付けると 01 はダブルアウト
 *   例: node scripts/cpu-match.mjs 100 strong,normal 01 501 dbl
 *       node scripts/cpu-match.mjs 100 normal,easy cricket
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';

export const MAX_STEPS = 3000; // これを超えたら「長引いた」として数える（01・50 ラウンド・2 人でも 300 投）

export function playMatch({ profiles, seed, mode = '01', start = 501, doubleOut = false }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, mode, start, doubleOut });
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

export function runMatches({ games, profiles, seedBase = 1, mode = '01', start = 501, doubleOut = false }) {
    const n = profiles.length;
    // wins[i]：profiles[i] の勝ち数、draws：引き分け・上限で終わった数
    const result = { wins: profiles.map(() => 0), avg: profiles.map(() => 0), turns: profiles.map(() => 0), draws: 0, limit: 0, long: 0, stuck: 0, slowest: 0, firstWins: 0, finished: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, steps, slowest } = playMatch({ profiles: seated, seed: seedBase + i, mode, start, doubleOut });
        result.slowest = Math.max(result.slowest, slowest);
        if (!game.isOver()) {
            if (steps >= MAX_STEPS) result.long++;
            else result.stuck++;
            continue;
        }
        result.finished++;
        if (game.state.result.reason === 'limit') result.limit++;
        seated.forEach((_, s) => {
            const k = (s + shift) % n;
            result.avg[k] += game.average(s);
            result.turns[k]++;
        });
        const w = game.winner;
        if (w === null) {
            result.draws++;
            continue;
        }
        if (w === game.first) result.firstWins++;
        result.wins[(w + shift) % n]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const profiles = (process.argv[3] ?? 'normal,easy').split(',');
    const mode = process.argv[4] ?? '01';
    const start = Number(process.argv[5] ?? 501);
    const doubleOut = process.argv.includes('dbl');
    if (profiles.length !== 2 || profiles.some(p => !PROFILES[p])) throw new Error('強さを2つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles, mode, start, doubleOut });
    const avg = (total, count) => (total / Math.max(1, count)).toFixed(1);
    console.log(`${games}試合（${profiles.join(' 対 ')}・${mode}${mode === '01' ? `・${start}${doubleOut ? '・ダブルアウト' : ''}` : ''}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p} ${r.wins[i]}勝（3投あたりの平均 ${avg(r.avg[i], r.turns[i])}点）`).join('・') + `・引き分け ${r.draws}・ラウンド上限で終了 ${r.limit}・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`最初に投げる人の勝ち ${r.firstWins}/${r.finished}・1手の考える時間の最長 ${r.slowest}ms`);
}
