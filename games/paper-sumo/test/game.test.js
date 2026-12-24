import { test, expect } from 'vitest';
import { LEVELS, createGame, step, applyCommand, replay, restore } from '../public/js/game.js';
import { runMatches } from '../scripts/cpu-match.mjs';

function play(level, seed, gap = 35) {
    const state = createGame({ level, seed });
    while (state.phase === 'play' && state.frame < 60 * 600) {
        if (state.frame % gap === 0) applyCommand(state, { type: 'tap', seat: 0, x: 0 });
        step(state);
    }
    return state;
}

test('どの強さも終わりまで進み、記録から再現できる', () => {
    for (const level of LEVELS) {
        const state = play(level, 7);
        expect(state.phase).toBe('over');
        expect(replay(state, state.log, state.frame)).toEqual(state);
    }
});

test('続けてたたくと転ぶ', () => {
    const state = createGame({ mode: 'two' });
    let down = false;
    while (state.frame < 400 && !down) {
        applyCommand(state, { type: 'tap', seat: 0, x: 0 });
        step(state, (e) => { down ||= e.type === 'bout' && e.reason === 'down'; });
    }
    expect(down).toBe(true);
});

test('つよいはふつうに、ふつうはやさしいに勝ち越す', () => {
    expect(runMatches(40, 'strong', 'normal').wins[0]).toBeGreaterThan(24);
    expect(runMatches(40, 'normal', 'easy').wins[0]).toBeGreaterThan(24);
});

test('CPU の席は人が動かせず、途中の保存を読み直せる', () => {
    const state = createGame({ seed: 3 });
    for (let i = 0; i < 100; i++) step(state);
    expect(applyCommand(state, { type: 'tap', seat: 1, x: 0 })).toBe(false);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play', level: 'easy' })).toBeNull();
});
