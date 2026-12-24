import { test, expect } from 'vitest';
import { LEVELS, createGame, applyCommand, judge, restore, replay } from '../public/js/game.js';
import { choose } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';

function play(level, seed) {
    const state = createGame({ level, seed });
    for (let i = 0; state.phase === 'play' && i < 100; i++) applyCommand(state, { type: 'pick', zone: (i * 5 + seed) % 6 });
    return state;
}

test('どの強さも終わりまで進み、記録から再現できる', () => {
    for (const level of LEVELS) {
        for (let seed = 1; seed <= 30; seed++) {
            const state = play(level, seed);
            expect(state.phase).toBe('over');
            expect(judge(state)).not.toBeNull();
            expect(replay(state, state.log)).toEqual(state);
        }
    }
});

test('CPU は、あなたの今の選び方を見ずに決める', () => {
    for (const level of LEVELS) {
        const a = createGame({ level, seed: 9 });
        const b = createGame({ level, seed: 9 });
        applyCommand(a, { type: 'pick', zone: 0 });
        applyCommand(b, { type: 'pick', zone: 5 });
        expect(a.kicks[0].dive).toBe(b.kicks[0].dive);
    }
    expect(choose([], 'kick', 'strong', () => 0.5)).toBeGreaterThanOrEqual(0);
});

test('途中の保存を読み直せる。壊れた保存と終わった回は読まない', () => {
    const state = createGame({ seed: 2 });
    applyCommand(state, { type: 'pick', zone: 1 });
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, level: 'easy', seed: 1, log: [9] })).toBeNull();
    expect(restore(play('normal', 1))).toBeNull();
});

test('つよい CPU は、ふつうに勝ち越し、ふつうは、やさしいに勝ち越す', () => {
    const top = runMatches(600, 'strong', 'normal');
    expect(top.a).toBeGreaterThan(top.b);
    const low = runMatches(600, 'normal', 'easy');
    expect(low.a).toBeGreaterThan(low.b);
});
