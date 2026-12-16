/**
 * CPU 同士を多数回対戦させて、勝率・得点・配りの数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を4つ。席0と2、席1と3が組）] [目標の点]
 *   例: node scripts/cpu-match.mjs 200 strong,normal,strong,normal
 * 席や親の有利・不利がないように、強さの並びを試合ごとに1つずつ回す
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, target = 501 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, target });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, target = 501 }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = { finished: 0, stuck: 0, rounds: [], scores: Array.from({ length: count }, () => []), wins };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, target });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.rounds.push(game.round);
        game.players.forEach(p => result.scores[slot(p.id)].push(game.scores[p.id % 2]));
        game.winners.forEach(id => { wins[slot(id)] += 1; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const profiles = (process.argv[3] ?? 'normal,normal,normal,normal').split(',');
    const target = Number(process.argv[4] ?? 501);
    if (profiles.length !== 4) throw new Error('強さは4つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, target });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    const sorted = [...r.rounds].sort((a, b) => a - b);
    console.log(`${games}試合（${target}点・4人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    console.log(`配りの数 平均 ${avg(r.rounds)}（最短 ${sorted[0]}・中央 ${sorted[Math.floor(sorted.length / 2)]}・最長 ${sorted.at(-1)}）`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・組の得点の平均 ${avg(r.scores[i])}`));
}
