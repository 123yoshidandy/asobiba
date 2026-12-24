import { describe, test, expect } from 'vitest';
import { LEVELS, FOLDS, createGame, step, applyCommand, replay, restore, zoneAt, outcomeOf } from '../public/js/game.js';
import { fly } from '../scripts/autopilot.mjs';

test('風の帯は seed で決まり、最初は上昇の風', () => {
    const state = createGame({ seed: 9 });
    expect(zoneAt(state, 0).type).toBe('up');
    expect(zoneAt(state, 4)).toEqual(zoneAt(createGame({ seed: 9 }), 4));
});

test('飛ばすまでは止まっている', () => {
    const state = createGame({ seed: 1 });
    step(state);
    expect(state.frame).toBe(0);
    expect(applyCommand(state, { type: 'input', bits: 1 })).toBe(false);
});

test('どの難しさと折り方でも地面に降りて終わり、自動の操縦は目標に届くことがある', () => {
    for (const level of LEVELS) for (const fold of Object.keys(FOLDS)) {
        const runs = Array.from({ length: 30 }, (_, i) => fly(level, fold, { seed: (i + 1) * 7919, every: 6, delay: 6 }));
        expect(runs.every(s => s.phase === 'over')).toBe(true);
        expect(runs.filter(s => outcomeOf(s).won).length, `${level} ${fold}`).toBeGreaterThan(level === 'easy' ? 24 : 0);
    }
});

describe('記録からの再現', () => {
    test('同じ記録から同じ局面になる', () => {
        const state = fly('normal', 'turn', { seed: 5, every: 6, delay: 5 });
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });

    test('途中の保存を読み直せる', () => {
        const state = createGame({ seed: 6 });
        applyCommand(state, { type: 'throw', power: 700, angle: 20 });
        for (let i = 0; i < 60; i++) step(state);
        expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
        expect(restore({ version: 1, phase: 'play', level: 'easy', fold: 'float' })).toBeNull();
    });
});
