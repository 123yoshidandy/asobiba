import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/skyscrapers/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('ビルの見える数の決まり', () => {
    const answer = [1, 2, 3, 2, 3, 1, 3, 1, 2];
    const none = [0, 0, 0];
    const clues = { top: [3, 2, 1], bottom: [1, 2, 2], left: [3, 2, 1], right: [1, 2, 2] };
    const puzzle = { size: 3, clues, givens: answer.map((v, i) => (i === 0 ? v : 0)) };
    const check = (p, values) => type.check(p, { ...type.initialState(p), values });
    const only = (side, list) => ({ size: 3, clues: { top: none, bottom: none, left: none, right: none, [side]: list }, givens: new Array(9).fill(0) });

    it('外の数字に合えば解け、途中や1マス違う盤は解けていない', () => {
        expect(check(puzzle, answer)).toEqual({ solved: true, errors: [] });
        expect(check(puzzle, answer.map((v, i) => (i === 4 ? 0 : v))).solved).toBe(false);
        expect(check(puzzle, answer.map((v, i) => (i === 4 ? 1 : v))).solved).toBe(false);
    });

    it('上・下・左・右の、どの外の数字も、合わなければその列を示す', () => {
        // answer の左上の列・行は、上と左から3棟、下と右から1棟見える
        expect(check(only('top', [1, 0, 0]), answer).errors).toEqual([0, 3, 6]);
        expect(check(only('bottom', [3, 0, 0]), answer).errors).toEqual([0, 3, 6]);
        expect(check(only('left', [1, 0, 0]), answer).errors).toEqual([0, 1, 2]);
        expect(check(only('right', [3, 0, 0]), answer).errors).toEqual([0, 1, 2]);
    });

    it('はじめの数字は変えられない', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 2 })).toBe(state);
    });
});
