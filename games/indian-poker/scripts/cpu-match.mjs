/**
 * CPU 同士を多数回対戦させて、最後のチップ・勝ちの割合・かかった手数を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜4つ）] [1試合のラウンド数]
 *   例: node scripts/cpu-match.mjs 300 strong,normal,normal,normal 20
 * 席による有利・不利がないように、強さの並びを試合ごとに回す（ボタンの位置もシードで変わる）
 * ポーカーは運の要素が大きい。強さの差は、チップの増え方（平均の最後のチップ）で見る。ゼロサムなので、全員の平均は初期のチップと同じ
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rounds = 20 }) {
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
export function runMatches({ games, profiles, rounds = 20, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, steps: [], rounds: [], chips: Array.from({ length: count }, () => []), wins: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const { game, steps } = playMatch({ profiles: seated, seed: seedBase + i, rounds });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.steps.push(steps);
        result.rounds.push(game.round);
        game.players.forEach(p => result.chips[(p.id + shift) % count].push(p.chips));
        game.winners.forEach(id => { result.wins[(id + shift) % count] += 1 / game.winners.length; });
    }
    return result;
}

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / Math.max(1, list.length);
const stderr = (list) => {
    const m = mean(list);
    return Math.sqrt(list.reduce((sum, v) => sum + (v - m) ** 2, 0) / Math.max(1, list.length - 1) / Math.max(1, list.length));
};

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'strong,normal,normal,normal').split(',');
    const rounds = Number(process.argv[4] ?? 20);
    const count = profiles.length;
    if (count < 2 || count > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds });
    console.log(`${games}試合（${count}人・${rounds}ラウンド：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・1試合の手数 平均 ${mean(r.steps).toFixed(0)}（ラウンド数 平均 ${mean(r.rounds).toFixed(1)}）`);
    console.log(`公平なら、最後のチップは平均 100・勝ち ${(100 / count).toFixed(1)}%`);
    profiles.forEach((p, i) => {
        const wins = `${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%`;
        console.log(`${i + 1}番目（${p}）最後のチップ 平均 ${mean(r.chips[i]).toFixed(0)} ±${stderr(r.chips[i]).toFixed(0)}・勝ち ${wins}`);
    });
    if (r.stuck > 0) process.exitCode = 1;
}
