/**
 * CPU 同士を多数回対戦させて、勝率・得点・配りの数・終わり方を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random を2つ）] [目標（p1000,h1,h3,h5）]
 *   例: node scripts/cpu-match.mjs 100 strong,normal h3
 * 席や親の有利・不利がないように、強さの並びを試合ごとに入れ替える
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 20000;

export function playMatch({ profiles, seed, goal = 'h3' }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed, goal });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
        steps++;
    }
    return game;
}

export function runMatches({ games, profiles, seedBase = 1, goal = 'h3' }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const result = { finished: 0, stuck: 0, rounds: [], scores: Array.from({ length: count }, () => []), wins };
    for (let i = 0; i < games; i++) {
        const shift = i % count;
        const seated = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: seated, seed: seedBase + Math.floor(i / count), goal });
        if (!game.isOver()) { result.stuck++; continue; }
        const slot = (seat) => (seat + shift) % count;
        result.finished++;
        result.rounds.push(game.round);
        game.players.forEach(p => result.scores[slot(p.id)].push(game.scores[p.id]));
        game.winners.forEach(id => { wins[slot(id)] += 1; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const profiles = (process.argv[3] ?? 'normal,normal').split(',');
    const goal = process.argv[4] ?? 'h3';
    if (profiles.length !== 2) throw new Error('強さは2つ指定します');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles, goal });
    const avg = (list) => (list.reduce((s, v) => s + v, 0) / Math.max(1, list.length)).toFixed(1);
    console.log(`${games}試合（${goal}・2人：${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}・局数の平均 ${avg(r.rounds)}`);
    profiles.forEach((p, i) => console.log(`${i + 1}番目（${p}）の勝率 ${(r.wins[i] / Math.max(1, r.finished) * 100).toFixed(1)}%・得点の平均 ${avg(r.scores[i])}`));
}
