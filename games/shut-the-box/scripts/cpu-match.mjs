/**
 * CPU 同士を多数回対戦させて、点数の平均・分布・箱を閉じた率・勝率を数える（点数は低いほどよい）
 * 使い方: node scripts/cpu-match.mjs [試合数] [席ごとの強さ（easy,normal,strong,random）]
 *   例: node scripts/cpu-match.mjs 1000 strong,normal   （2人の勝率）
 *       node scripts/cpu-match.mjs 1000 normal,easy,random
 */

import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';

const MAX_STEPS = 2000;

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

export function runMatches({ games, profiles, seedBase = 1 }) {
    const count = profiles.length;
    const result = { finished: 0, stuck: 0, totals: Array.from({ length: count }, () => []), shut: Array(count).fill(0), turns: Array(count).fill(0), wins: Array(count).fill(0) };
    for (let i = 0; i < games; i++) {
        // 席の有利不利がないように、席の並びを試合ごとに回して配る
        const shift = i % count;
        const order = profiles.map((_, seat) => profiles[(seat + shift) % count]);
        const game = playMatch({ profiles: order, seed: seedBase + i });
        if (!game.isOver()) {
            result.stuck++;
            continue;
        }
        result.finished++;
        const origin = (seat) => (seat + shift) % count; // 元の席の番号
        game.results().forEach(r => {
            result.totals[origin(r.seat)].push(r.total);
            result.turns[origin(r.seat)] += r.scores.length;
            result.shut[origin(r.seat)] += r.scores.filter(s => s === 0).length;
        });
        game.winners.forEach(id => { result.wins[origin(id)] += 1 / game.winners.length; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 500);
    const profiles = (process.argv[3] ?? 'strong,normal').split(',');
    if (profiles.some(p => !PROFILES[p])) throw new Error(`強さは ${Object.keys(PROFILES).join('・')} のどれかです`);
    const started = Date.now();
    const r = runMatches({ games, profiles });
    const pct = (n, d = r.finished) => `${(n / Math.max(1, d) * 100).toFixed(1)}%`;
    console.log(`${games}試合（${profiles.join(' / ')}）${Date.now() - started}ms`);
    console.log(`終わった ${r.finished}・進まなくなった ${r.stuck}`);
    profiles.forEach((p, i) => {
        const list = [...r.totals[i]].sort((a, b) => a - b);
        const avg = list.reduce((s, v) => s + v, 0) / Math.max(1, list.length);
        const q = (x) => list[Math.floor((list.length - 1) * x)];
        console.log(`席${i}（${p}）平均 ${avg.toFixed(1)}（中央 ${q(0.5)}・最低 ${list[0]}・最高 ${list.at(-1)}）・箱を閉じた率 ${pct(r.shut[i], r.turns[i])}・勝率 ${pct(r.wins[i])}`);
    });
}
