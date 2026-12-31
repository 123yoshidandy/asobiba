/**
 * CPU 同士を多数回対戦させて、勝率を数える（蹴る順は1試合ごとに入れ替える）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 */

import { createGame, judge, goalsOf } from '../public/js/game.js';
import { choose, MISS, saveChance } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';

export function playMatch(first, second, seed) {
    const random = createRandom(seed);
    const state = createGame({ seed });
    // 席 you が first、cpu が second
    const levels = { you: first, cpu: second };
    while (!judge(state)) {
        const by = state.kicks.length % 2 === 0 ? 'you' : 'cpu';
        const keeper = by === 'you' ? 'cpu' : 'you';
        const kick = choose(state.kicks, 'kick', levels[by], random, by);
        const dive = choose(state.kicks, 'keep', levels[keeper], random, keeper);
        const result = random() < MISS[kick] ? 'miss' : random() < saveChance(kick, dive) ? 'save' : 'goal';
        state.kicks.push({ by, kick, dive, result });
    }
    return { winner: judge(state), goals: [goalsOf(state, 'you'), goalsOf(state, 'cpu')], kicks: state.kicks.length };
}

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const r = series(games, a, b, seedBase - 1);
    return { winsA: r.a, winsB: r.b, draws: r.draws };
}

function series(games, a, b, from = 0) {
    const result = { a: 0, b: 0, draws: 0, kicks: 0 };
    for (let i = from; i < from + games; i++) {
        const swap = i % 2 === 1;
        const { winner, kicks } = playMatch(swap ? b : a, swap ? a : b, i + 1);
        result.kicks += kicks;
        if (winner === 'draw') result.draws++;
        else result[(winner === 'you') !== swap ? 'a' : 'b']++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 1000);
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    const r = runMatches(games, a, b);
    console.log(`${games}試合 ${a} ${r.a}勝・${b} ${r.b}勝・引き分け ${r.draws}・平均 ${(r.kicks / games).toFixed(1)} 本`);
}
