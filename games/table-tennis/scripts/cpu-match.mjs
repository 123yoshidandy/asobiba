/**
 * CPU 同士を多数回対戦させて、勝ち数を数える（台の難しさは「ふつう」でそろえる）
 * 使い方: node scripts/cpu-match.mjs [試合数] [強さ,強さ]
 */

import { createGame, step, applyCommand, arrivalOf, endX, serverOf } from '../public/js/game.js';
import { cpuPlan, PROFILES } from '../public/js/cpu-player.js';

// 席0（手前）を、CPU の考えで動かす
function drive(state, level, memo) {
    const p = PROFILES[level];
    const f = state.flight;
    const coming = state.sub === 'rally' && f.hitter === 1;
    const to = coming && f.t >= p.react ? endX(f) : 0;
    const x = state.racket[0] + Math.max(-p.speed, Math.min(p.speed, to - state.racket[0]));
    applyCommand(state, { type: 'move', x: Math.max(-100, Math.min(100, Math.round(x * 100))) });
    const serving = state.sub === 'serve' && state.wait === 0 && serverOf(state) === 0;
    if (!coming && !serving) return;
    if (memo.flight !== f) {
        const view = { ...state, flight: f, racket: [state.racket[1], state.racket[0]] };
        memo.plan = cpuPlan(view, level);
        state.cpuRng = view.cpuRng;
        memo.flight = f;
    }
    const plan = memo.plan;
    if (serving || (!plan.miss && f.t === arrivalOf(f) + plan.offset)) {
        applyCommand(state, { type: 'swing', x: Math.round(state.racket[0] * 100), ...plan.stroke });
        if (serving) memo.flight = undefined;
    }
}

export function playMatch(a, b, seed) {
    const state = createGame({ level: 'normal', seed });
    state.cpu = b;
    const memo = {};
    while (state.phase === 'play' && state.frame < 60 * 60 * 20) {
        drive(state, a, memo);
        step(state);
    }
    return state;
}

// (局数, a, b) のほかに、{ games, a, b, seedBase } でも呼べる（scripts/cpu-strength.mjs が使う。1局ごとに側を入れ替える）
export function runMatches({ games, a, b, seedBase = 1 }, ...rest) {
    if (typeof arguments[0] === 'number') return series(arguments[0], ...rest);
    const r = { winsA: 0, winsB: 0, stuck: 0 };
    for (let seed = seedBase; seed < seedBase + games; seed++) {
        const swap = seed % 2 === 0;
        const s = playMatch(swap ? b : a, swap ? a : b, seed);
        if (s.phase !== 'over') r.stuck++;
        else if ((s.points[0] > s.points[1]) !== swap) r.winsA++;
        else r.winsB++;
    }
    return r;
}

function series(games, a, b) {
    const result = { wins: [0, 0], frames: 0, longest: 0, unfinished: 0 };
    for (let i = 0; i < games; i++) {
        const s = playMatch(a, b, i + 1);
        if (s.phase !== 'over') result.unfinished++;
        else result.wins[s.points[0] > s.points[1] ? 0 : 1]++;
        result.frames += s.frame;
        result.longest += s.longest;
    }
    return result;
}

if (import.meta.url === `file://${process.argv[1]}`) {
    const games = Number(process.argv[2] ?? 200);
    const [a, b] = (process.argv[3] ?? 'strong,normal').split(',');
    const r = runMatches(games, a, b);
    console.log(`${games}試合 ${a} ${r.wins[0]}勝・${b} ${r.wins[1]}勝・未了 ${r.unfinished}・平均 ${(r.frames / games / 60).toFixed(0)} 秒・最長ラリー平均 ${(r.longest / games).toFixed(1)}`);
}
