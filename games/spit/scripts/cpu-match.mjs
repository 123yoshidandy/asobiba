/**
 * CPU 同士を多数回対戦させて、勝ちの割合・手数・パスと行き詰まりの数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2つ）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal
 * 先に出す人の有利・不利がないように、強さの並びを試合ごとに入れ替える。同点（引き分け）は、双方の勝ちに数えず、別に数える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return { game, steps };
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1 }) {
    const result = { finished: 0, stuck: 0, steps: [], wins: [0, 0], draws: 0, byCount: 0, flips: [] };
    for (let i = 0; i < games; i++) {
        const swap = i % 2 === 1;
        const seated = swap ? [profiles[1], profiles[0]] : profiles;
        const { game, steps } = playMatch({ profiles: seated, seed: seedBase + i });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.steps.push(steps);
        result.flips.push(game.flips);
        if (game.reason === 'count') result.byCount++;
        if (game.winners.length === 2) result.draws++;
        else result.wins[swap ? 1 - game.winners[0] : game.winners[0]]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length !== 2) throw new Error('強さは2つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const rate = (n, total) => `${(n / Math.max(1, total) * 100).toFixed(1)}%`;
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・山札切れで決まった ${r.byCount}・引き分け ${r.draws}`);
    console.log(`1試合の手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・山札をめくった回数 平均 ${avg(r.flips)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i], r.finished)}`));
    if (r.stuck > 0 || r.finished === 0) process.exitCode = 1;
}
