/**
 * CPU 同士を多数回対戦させて、勝率・ラウンド数・手数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random をカンマで 2〜4 つ）]
 *   例: node scripts/cpu-match.mjs 300 strong,normal
 *       node scripts/cpu-match.mjs 200 strong,normal,normal
 * 席の有利・不利が出ないように、強さの並びを試合ごとにずらす
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える。同時に残った人は、勝ちを等分する
export function runMatches({ games, profiles, seedBase = 1 }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = { finished: 0, stuck: 0, steps: [], rounds: [], wins };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.steps.push(game.commands.length);
        result.rounds.push(game.round);
        game.winners.forEach(id => { wins[slot(id)] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const count = profiles.length;
    if (count < 2 || count > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const sorted = [...r.steps].sort((a, b) => a - b);
    console.log(`${games}試合（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`手数 平均 ${avg(r.steps)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）・ラウンド数 平均 ${avg(r.rounds)}`);
    // 同じ強さが並ぶときは、強さごとに合計して出す
    const kinds = [...new Set(profiles)];
    kinds.forEach(kind => {
        const seats = profiles.map((p, i) => (p === kind ? i : -1)).filter(i => i >= 0);
        const total = seats.reduce((s, i) => s + r.wins[i], 0);
        console.log(`${kind}（${seats.length}席）の勝率 ${(total / Math.max(1, r.finished) * 100).toFixed(1)}%（1席あたり ${(total / seats.length / Math.max(1, r.finished) * 100).toFixed(1)}%）`);
    });
    console.log(`公平なら 1席あたり ${(100 / count).toFixed(1)}%`);
}
