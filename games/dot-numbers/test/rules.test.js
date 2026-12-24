import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/dot-numbers/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('白丸と黒丸の決まり', () => {
    const blank = { size: 4, right: new Array(16).fill(0), down: new Array(16).fill(0), givens: new Array(16).fill(0) };
    const errorsOf = (puzzle, marks) => type.check(puzzle, {
        ...type.initialState(puzzle), values: Array.from({ length: puzzle.size ** 2 }, (_, i) => marks[i] ?? 0)
    }).errors;
    const dotted = (dot) => ({ ...blank, right: blank.right.map((v, i) => (i === 0 ? dot : v)) });

    it('正しい盤は解け、途中や違う盤は解けていない', () => {
        const puzzle = { size: 2, right: [1, 0, 2, 0], down: [1, 2, 0, 0], givens: [1, 0, 0, 0] };
        const check = (values) => type.check(puzzle, { ...type.initialState(puzzle), values });
        expect(check([1, 2, 2, 1])).toEqual({ solved: true, errors: [] });
        expect(check([1, 2, 2, 0]).solved).toBe(false);
        expect(check([1, 2, 2, 2]).solved).toBe(false);
    });

    it('行・列の重なり、白丸、黒丸、丸のない所は、それぞれまちがいを示す', () => {
        expect(errorsOf(blank, { 0: 3, 2: 3 })).toEqual([0, 2]);
        expect(errorsOf(blank, { 0: 3, 8: 3 })).toEqual([0, 8]);
        expect(errorsOf(dotted(1), { 0: 1, 1: 3 })).toEqual([0, 1]);
        expect(errorsOf(dotted(2), { 0: 3, 1: 4 })).toEqual([0, 1]);
        expect(errorsOf(blank, { 0: 2, 1: 3 })).toEqual([0, 1]);
        expect(errorsOf(blank, { 0: 2, 1: 4 })).toEqual([0, 1]);
        expect(errorsOf(blank, { 0: 1, 1: 3 })).toEqual([]);
    });

    it('はじめの数字は変えられない', () => {
        const puzzle = { ...blank, givens: blank.givens.map((v, i) => (i === 0 ? 1 : v)) };
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 2 })).toBe(state);
    });
});
