import { describe, test, expect } from 'vitest';
import { LEVELS, MODES, SPOTS, createGame, step, applyCommand, replay, restore, launch, moveBall, idealPower, pointsOf } from '../public/js/game.js';
import { runMatches } from '../scripts/cpu-match.mjs';

test('理想の強さで投げると、どの場所からも入る', () => {
    SPOTS.forEach((_, i) => {
        const ball = launch(i, idealPower(i), 0);
        while (!ball.done && !ball.made) moveBall(ball);
        expect(pointsOf(ball, i), `${i}`).toBeGreaterThanOrEqual(2);
    });
});

function play(state, frames = 20000, power = (i) => idealPower(i)) {
    while (state.phase === 'play' && state.frame < frames) {
        if (state.sub === 'aim') applyCommand(state, { type: 'shot', power: Math.round(power(state.shot) * 1000), aim: 10 });
        step(state);
    }
    return state;
}

test('どの難しさと遊び方でも最後まで進み、つよいはふつうに勝ち越す', () => {
    for (const level of LEVELS) for (const mode of MODES) {
        const state = play(createGame({ level, mode, seed: 3 }));
        expect(state.phase).toBe('over');
        expect(state.shots[0]).toHaveLength(SPOTS.length);
        expect(state.shots[1]).toHaveLength(mode === 'versus' ? SPOTS.length : 0);
    }
    const { wins } = runMatches(60, 'strong', 'normal');
    expect(wins[0]).toBeGreaterThan(wins[1] * 2);
});

describe('記録からの再現', () => {
    test('同じ記録から同じ局面になる', () => {
        const state = play(createGame({ mode: 'versus', seed: 5 }));
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });

    test('途中の保存を読み直すと、同じように進む', () => {
        const state = play(createGame({ mode: 'versus', seed: 6 }), 200);
        const copy = restore(JSON.parse(JSON.stringify(state)));
        expect(copy).toEqual(state);
        expect(play(copy)).toEqual(play(state));
        expect(restore({ version: 1, phase: 'play', level: 'easy', mode: 'solo' })).toBeNull();
    });
});
