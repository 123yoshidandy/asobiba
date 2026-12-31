/**
 * CPU 同士を多数回対戦させて、勝率と平均点を数える（風は両者に同じ）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 */

import { DISTANCES, TOTAL, ARROWS, RULES, scoreOf } from '../public/js/game.js';
import { cpuShot } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

export function playMatch(a, b, seed, field = 'normal') {
    const random = createRandom(seed);
    const max = RULES[field].wind;
    const total = [0, 0];
    for (let i = 0; i < TOTAL + 5; i++) {
        const d = DISTANCES[Math.min(2, Math.floor(i / ARROWS))];
        const drift = { x: (random() * 2 - 1) * max * d.wind, y: (random() * 2 - 1) * max * 0.3 * d.wind };
        const shots = [a, b].map(level => cpuShot(level, { drift, drop: d.drop, radius: d.radius }, random));
        if (i < TOTAL) shots.forEach((s, k) => { total[k] += scoreOf(s.x, s.y, d.radius); });
        if (i >= TOTAL - 1 && total[0] !== total[1]) return { winner: total[0] > total[1] ? 0 : 1, total };
        if (i >= TOTAL) return { winner: Math.hypot(shots[0].x, shots[0].y) < Math.hypot(shots[1].x, shots[1].y) ? 0 : 1, total };
    }
    return { winner: null, total };
}

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const r = series(games, a, b, undefined, seedBase - 1);
    return { winsA: r.wins[0], winsB: r.wins[1], draws: r.draws };
}

function series(games, a, b, field, from = 0) {
    const result = { wins: [0, 0], draws: 0, points: [0, 0] };
    for (let i = from; i < from + games; i++) {
        const { winner, total } = playMatch(a, b, i + 1, field);
        if (winner === null) result.draws++;
        else result.wins[winner]++;
        total.forEach((v, k) => { result.points[k] += v; });
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    const r = runMatches(games, a, b);
    console.log(`${games}試合 ${a} ${r.wins[0]}勝（平均 ${(r.points[0] / games).toFixed(1)} 点）・${b} ${r.wins[1]}勝（平均 ${(r.points[1] / games).toFixed(1)} 点）・引き分け ${r.draws}`);
}
