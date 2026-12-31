/**
 * CPU 同士を1対1で対戦させて、勝ち数を数える（席は1戦ごとに入れ替える）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 */

import { createGame, step } from '../public/js/game.js';

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const r = series(games, a, b, seedBase - 1);
    return { winsA: r.wins[0], winsB: r.wins[1], draws: r.draws };
}

function series(games, a, b, from = 0) {
    const result = { wins: [0, 0], draws: 0, frames: 0 };
    for (let i = from; i < from + games; i++) {
        const swap = i % 2;
        const levels = swap ? [b, a] : [a, b];
        const state = createGame({ seed: i * 7919 + 1, players: levels.map((level, n) => ({ name: `CPU${n + 1}`, isCPU: true, level })) });
        while (state.phase === 'play') step(state);
        result.frames += state.frame;
        if (state.winner < 0) result.draws++;
        else result.wins[state.winner === swap ? 0 : 1]++;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 100);
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    const r = runMatches(games, a, b);
    console.log(`${games}試合 ${a} ${r.wins[0]}勝・${b} ${r.wins[1]}勝・引き分け ${r.draws}・平均 ${(r.frames / games / 60).toFixed(0)} 秒`);
}
