import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/knight-walk/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('騎士の散歩の決まり', () => {
    // まん中がない 3×3。1 から 8 まで、騎士の動きで1周できる
    const answer = [1, 4, 7, 6, 0, 2, 3, 8, 5];
    const puzzle = { width: 3, height: 3, holes: [4], givens: answer.map(v => (v === 1 || v === 8 ? v : 0)) };
    const check = (values) => type.check(puzzle, { ...type.initialState(puzzle), values });

    it('順につながれば解け、途中や2つを入れ替えた盤は解けていない', () => {
        expect(check(answer)).toEqual({ solved: true, errors: [] });
        expect(check(answer.map(v => (v === 5 ? 0 : v))).solved).toBe(false);
        const swapped = answer.map(v => ({ 2: 3, 3: 2 })[v] ?? v);
        expect(check(swapped).solved).toBe(false);
        expect(check(swapped).errors).toContain(5);
    });

    it('はじめの数字と、盤にないマスは書き換えられない', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 2 })).toBe(state);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 4, value: 2 })).toBe(state);
    });
});
