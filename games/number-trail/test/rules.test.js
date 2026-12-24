import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/number-trail/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('数字の道の決まり', () => {
    const answer = [1, 2, 3, 6, 5, 4, 7, 8, 9];
    const puzzle = { size: 3, givens: answer.map(v => (v === 1 || v === 9 ? v : 0)) };
    const check = (values) => type.check(puzzle, { ...type.initialState(puzzle), values });

    it('1から順につながれば解け、途中や2つを入れ替えた盤は解けていない', () => {
        expect(check(answer)).toEqual({ solved: true, errors: [] });
        expect(check(answer.map(v => (v === 5 ? 0 : v))).solved).toBe(false);
        const swapped = answer.map(v => ({ 7: 8, 8: 7 })[v] ?? v);
        expect(check(swapped).solved).toBe(false);
        expect(check(swapped).errors).toContain(6);
    });

    it('はじめの数字は変えられない', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 2 })).toBe(state);
        expect(type.applyInput(puzzle, state, { type: 'note', cell: 8, value: 2 })).toBe(state);
    });
});
