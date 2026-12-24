/**
 * CPU 同士を多数回対戦させて、勝率と得点を数える
 * 使い方: node scripts/cpu-match.mjs [試合数] [人数] [席ごとの強さ（easy,normal,strong,random）]
 *   例: node scripts/cpu-match.mjs 1000 4 strong,normal,normal,normal
 * 席は、試合ごとに回して、席順の偏りを均す（勝ちが分かれたら、人数で割る）
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 5000;

export function playMatch({ profiles, seed }) {
    const game = new Game(profiles.map((p, i) => ({ name: `${p}${i}`, isCPU: true })), { seed });
    let steps = 0;
    while (!game.isOver() && steps < MAX_STEPS) {
        const seat = cpuActors(game)[0];
        if (seat === undefined || !runCpuStep(game, seat, PROFILES[profiles[seat]])) break;
        steps++;
    }
    return game;
}

export function runMatches({ games, profiles, seedBase = 1 }) {
    const count = profiles.length;
    const wins = Array(count).fill(0);
    const scores = Array(count).fill(0);
    let finished = 0;
    for (let i = 0; i < games; i++) {
        const seats = profiles.map((_, s) => profiles[(s + i) % count]);
        const game = playMatch({ profiles: seats, seed: seedBase + i });
        if (!game.isOver()) continue;
        finished++;
        game.results().forEach(r => { scores[(r.seat + i) % count] += r.score; });
        game.winners.forEach(id => { wins[(id + i) % count] += 1 / game.winners.length; });
    }
    return { finished, wins, scores };
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const count = Number(process.argv[3] ?? 4);
    const profiles = (process.argv[4] ?? Array(count).fill('normal').join(',')).split(',');
    if (profiles.length !== count) throw new Error('席の数と強さの数が合いません');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const r = runMatches({ games, profiles });
    console.log(`${games}試合（${count}人）終わった ${r.finished}`);
    profiles.forEach((p, i) => console.log(`${p}の勝率 ${(r.wins[i] / r.finished * 100).toFixed(1)}%・得点の平均 ${(r.scores[i] / r.finished).toFixed(1)}`));
}
