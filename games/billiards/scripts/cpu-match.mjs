/**
 * CPU 同士を多数回対戦させて、勝率・1試合の打数・ファウルの数・1手の考える時間を数える
 * 強さを2つ並べて2人戦にする。試合ごとに席を回す（どの強さも、先手も後手も同じだけ受け持つ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ] [eight]（eight でエイトボール）
 *   例: node scripts/cpu-match.mjs 100 strong,normal
 *       node scripts/cpu-match.mjs 100 normal,easy
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuSeat, PROFILES } from '../public/js/cpu-player.js';

export const MAX_SHOTS = 300; // これを超えたら「長引いた」として数える（1試合は、ふつう 20〜60 打）

export function playMatch({ profiles, seed, variant }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, variant });
    game.recordTracks = false; // 軌道は要らない（速く進める）
    let shots = 0;
    let slowest = 0;
    let fouls = 0;
    while (!game.isOver() && shots < MAX_SHOTS) {
        const seat = cpuSeat(game);
        const started = Date.now();
        if (seat === null || !runCpuStep(game, PROFILES[profiles[seat]], seat)) break; // 進まなかった
        slowest = Math.max(slowest, Date.now() - started);
        if (game.events.filter(e => e.type === 'shot').at(-1)?.foul) fouls++;
        shots++;
    }
    return { game, shots, slowest, fouls };
}

export function runMatches({ games, profiles, seedBase = 1, variant }) {
    const n = profiles.length;
    // wins[i]：profiles[i] の勝ち数
    const result = { wins: profiles.map(() => 0), long: 0, stuck: 0, slowest: 0, firstWins: 0, finished: 0, shots: 0, fouls: 0 };
    for (let i = 0; i < games; i++) {
        const shift = i % n;
        // 席 s には profiles[(s + shift) % n] が座る
        const seated = profiles.map((_, s) => profiles[(s + shift) % n]);
        const { game, shots, slowest, fouls } = playMatch({ profiles: seated, seed: seedBase + i, variant });
        result.slowest = Math.max(result.slowest, slowest);
        result.shots += shots;
        result.fouls += fouls;
        if (!game.isOver()) {
            if (shots >= MAX_SHOTS) result.long++;
            else result.stuck++;
            continue;
        }
        result.finished++;
        const w = game.winner;
        if (w === game.first) result.firstWins++;
        result.wins[(w + shift) % n]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 40);
    const profiles = (process.argv[3] ?? 'normal,easy').split(',');
    if (profiles.length !== 2 || profiles.some(p => !PROFILES[p])) throw new Error('強さを2つ（easy・normal・strong・random）');
    const started = Date.now();
    const r = runMatches({ games, variant: process.argv[4], profiles });
    const rate = (wins) => `${(wins / Math.max(1, r.finished) * 100).toFixed(0)}%`;
    console.log(`${games}試合（${profiles.join(' 対 ')}）${Math.round((Date.now() - started) / 1000)}秒`);
    console.log(profiles.map((p, i) => `${p} ${r.wins[i]}勝（${rate(r.wins[i])}）`).join('・') + `・長引いた ${r.long}・進まなくなった ${r.stuck}`);
    console.log(`先に打つ人の勝ち ${r.firstWins}/${r.finished}・1試合の打数 平均${(r.shots / Math.max(1, games)).toFixed(1)}・ファウル 平均${(r.fouls / Math.max(1, games)).toFixed(1)}・1手の考える時間の最長 ${r.slowest}ms`);
}
