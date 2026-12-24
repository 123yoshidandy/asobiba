import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/clock-solitaire/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('時計ソリティアの決まり', () => {
    // 真ん中（K の場所）に A と 2、1時に K、2時に K
    const puzzle = { piles: Array.from({ length: 13 }, (_, i) => ({ 12: [0, 1], 0: [12], 1: [25] })[i] ?? []) };
    const play = (picks) => picks.reduce((state, pick) => type.applyInput(puzzle, state, { pick }), type.initialState(puzzle));

    it('全部の札を選べば解け、途中は解けていない', () => {
        expect(type.check(puzzle, play([0, 0, 1, 0])).solved).toBe(true);
        expect(type.check(puzzle, play([0, 0, 1])).solved).toBe(false);
    });

    it('選んだ札は、もう選べない', () => {
        const state = play([0, 0]);
        expect(type.applyInput(puzzle, state, { pick: 0 })).toBe(state);
        expect(type.check(puzzle, { moves: '0000' }).solved).toBe(false);
    });
});
