/**
 * CPU 同士を多数回対戦させて、勝ち数を数える（席は1試合ごとに入れ替える）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 */

import { createGame, step, applyCommand } from '../public/js/game.js';
import { cpuTap } from '../public/js/cpu-player.js';

export function playMatch(levels, seed) {
    const state = createGame({ seed, mode: 'two' });
    while (state.phase === 'play' && state.frame < 60 * 60 * 10) {
        for (const seat of seed % 4 < 2 ? [0, 1] : [1, 0]) {
            if (state.sub !== 'fight') break;
            const x = cpuTap(state, seat, levels[seat]);
            if (x !== null) applyCommand(state, { type: 'tap', seat, x });
        }
        step(state);
    }
    return state;
}

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const r = series(games, a, b, seedBase - 1);
    return { winsA: r.wins[0], winsB: r.wins[1], stuck: r.unfinished };
}

function series(games, a, b, from = 0) {
    const result = { wins: [0, 0], frames: 0, bouts: 0, unfinished: 0 };
    for (let i = from; i < from + games; i++) {
        const swap = i % 2;
        const s = playMatch(swap ? [b, a] : [a, b], i + 1);
        if (s.phase !== 'over') result.unfinished++;
        else result.wins[(s.wins[0] > s.wins[1] ? 0 : 1) ^ swap]++;
        result.frames += s.frame;
        result.bouts += s.bout;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    const r = runMatches(games, a, b);
    console.log(`${games}試合 ${a} ${r.wins[0]}勝・${b} ${r.wins[1]}勝・未了 ${r.unfinished}・平均 ${(r.frames / games / 60).toFixed(0)} 秒・${(r.bouts / games).toFixed(1)} 番`);
}
