/**
 * CPU 同士を多数回対戦させて、合計打数の平均・勝ち数・1打の考える時間を数える
 * 強さを並べて 1〜4 人戦にする。試合ごとに席を回す（どの強さも、先に打つ席と後に打つ席を同じだけ受け持つ）
 * ボールどうしは当たらないので、人数が増えても、1人あたりの打数は変わらない。比べるのは「合計打数の平均」（少ないほうが強い）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ,…]
 *   例: node scripts/cpu-match.mjs 100 strong,normal
 *       node scripts/cpu-match.mjs 60 strong,normal,easy
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';

export const MAX_STEPS = 9 * 4 * 8 * 2; // これを超えたら「長引いた」として数える（全員が毎ホール8打でも 9×4×8）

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
    // totals[i]：profiles[i] の合計打数の和、wins[i]：その勝ち数（同点の勝ちも勝ち）
    const result = { totals: profiles.map(() => 0), wins: profiles.map(() => 0), plays: profiles.map(() => 0), long: 0, stuck: 0, slowest: 0, finished: 0, ties: 0 };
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
        if (game.winners.length > 1) result.ties++;
        game.players.forEach((_, s) => {
            const k = (s + shift) % n;
            result.totals[k] += game.total(s);
            result.plays[k]++;
            if (game.winners.includes(s)) result.wins[k]++;
        });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 60);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length < 1 || profiles.length > 4 || profiles.some(p => !PROFILES[p])) throw new Error('強さを1〜4つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, profiles });
    console.log(`${games}試合（${profiles.join(' 対 ')}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p}${i} 平均 ${(r.totals[i] / Math.max(1, r.plays[i])).toFixed(1)}打・${r.wins[i]}勝`).join(' ／ ') + `・同点 ${r.ties}・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`終わった試合 ${r.finished}/${games}・1打の考える時間の最長 ${r.slowest}ms`);
}
