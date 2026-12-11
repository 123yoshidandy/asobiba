/**
 * CPU 同士を多数回対戦させて、勝ちの割合・点の平均・手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜4つ）] [ホール数（3・6・9）]
 *   例: node scripts/cpu-match.mjs 2000 strong,normal,normal,normal 9
 * 先に始める人の有利・不利がないように、強さの並びを試合ごとに回す。勝ちは、全ホールの合計の点が最も少ない人（同点は同着）
 * 公平なら、勝ちの割合は 1 ÷ 人数（同着があるので、少し多く数える）
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rounds = 9 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなくなった
        steps++;
    }
    return { game, steps };
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, rounds = 9, seedBase = 1 }) {
    const count = profiles.length;
    const result = {
        finished: 0, stuck: 0, steps: [], roundCount: 0, capped: 0,
        wins: Array(count).fill(0), roundWins: Array(count).fill(0), points: Array.from({ length: count }, () => [])
    };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const { game, steps } = playMatch({ profiles: seated, seed: seedBase + i, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.steps.push(steps);
        game.winners.forEach(seat => { result.wins[slot(seat)]++; });
        game.history.forEach(h => {
            result.roundCount++;
            if (h.capped) result.capped++;
            const best = Math.min(...h.points);
            h.points.forEach((value, seat) => { if (value === best) result.roundWins[slot(seat)]++; });
        });
        game.players.forEach(p => result.points[slot(p.id)].push(game.totals[p.id]));
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const rounds = Number(process.argv[4] ?? 9);
    const count = profiles.length;
    if (count < 2 || count > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const rate = (n, total) => `${(n / Math.max(1, total) * 100).toFixed(1)}%`;
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${rounds}ホール・${count}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・手数の上限で終えたホール ${r.capped}/${r.roundCount}`);
    console.log(`1試合の手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    console.log(`公平なら、勝ち ${(100 / count).toFixed(1)}%`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${rate(r.wins[i], r.finished)}・ホールの勝ち ${rate(r.roundWins[i], r.roundCount)}・点の平均 ${avg(r.points[i])}`));
    if (r.stuck > 0 || r.finished === 0) process.exitCode = 1;
}
