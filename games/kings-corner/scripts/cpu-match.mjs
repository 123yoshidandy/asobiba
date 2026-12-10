/**
 * CPU 同士を多数回対戦させて、勝率・得点・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2〜4つ）] [回数（1・3・5）]
 *   例: node scripts/cpu-match.mjs 200 strong,normal 3
 * 席や先手の有利・不利がないように、強さの並びを試合ごとに1つずつ回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, rounds = 3 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return { game, steps };
}

// 結果は、強さの並び（profiles の位置）ごとに数える。同点の勝ちは 1/人数 の勝ちとして数える
export function runMatches({ games, profiles, seedBase = 1, rounds = 3 }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = { finished: 0, stuck: 0, steps: [], scores: Array.from({ length: count }, () => []), wins };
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
        game.players.forEach(p => result.scores[slot(p.id)].push(game.scores[p.id]));
        game.winners.forEach(id => { wins[slot(id)] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'normal,normal').split(',');
    const rounds = Number(process.argv[4] ?? 3);
    if (profiles.length < 2 || profiles.length > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${games}試合（${rounds}回戦・${profiles.length}人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・1試合の操作数の平均 ${avg(r.steps)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・得点の平均 ${avg(r.scores[i])}`));
}
