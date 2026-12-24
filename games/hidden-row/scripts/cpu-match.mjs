/**
 * CPU 同士を多数回対戦させて、勝ちの割合を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong を2〜4つ）]
 *   例: node scripts/cpu-match.mjs 200 strong,normal
 * 席の有利・不利がないように、強さの並びを試合ごとに回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (!runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
        steps++;
    }
    return { game, steps };
}

export function runMatches({ games, profiles, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, steps: 0, wins: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const { game, steps } = playMatch({ profiles: seated, seed: seedBase + i });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        result.steps += steps;
        game.winners.forEach(id => { result.wins[(id + shift) % count] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.length < 2 || profiles.length > 4) throw new Error('強さは2〜4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const r = runMatches({ games, profiles });
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・1試合の手数 平均 ${(r.steps / Math.max(1, r.finished)).toFixed(0)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）勝ち ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%`));
    if (r.stuck > 0) process.exitCode = 1;
}
