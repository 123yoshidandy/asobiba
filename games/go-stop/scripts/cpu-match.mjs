/**
 * CPU 同士を多数回対戦させて、勝率・点・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [2人の強さ（easy,normal,strong,random）] [局数（1・3・5）] [上がり点（3・5・7）]
 *   例: node scripts/cpu-match.mjs 300 strong,normal
 * 席による有利・不利がないように、強さの並びを試合ごとに入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed, rounds = 3, threshold = 5 }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, rounds, threshold });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break; // 進まなかった
        steps++;
    }
    return game;
}

// 結果は、強さの並び（profiles の位置）ごとに数える
export function runMatches({ games, profiles, seedBase = 1, rounds = 3, threshold = 5 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, draws: 0, scores: Array.from({ length: count }, () => []), wins: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + i, rounds, threshold });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        if (game.winners.length > 1) result.draws++;
        game.players.forEach(p => result.scores[slot(p.id)].push(p.score));
        game.winners.forEach(id => { result.wins[slot(id)] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 300);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    const rounds = Number(process.argv[4] ?? 3);
    const threshold = Number(process.argv[5] ?? 5);
    if (profiles.length !== 2) throw new Error('強さは2つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, rounds, threshold });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${games}試合（${rounds}局・上がり点${threshold}：${profiles.join(' 対 ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・引き分け ${r.draws}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・点の平均 ${avg(r.scores[i])}`));
    if (r.stuck > 0) process.exitCode = 1;
}
