import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/binary-grid/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('ゼロイチならべの決まり', () => {
    // 1 は「0」、2 は「1」
    const answer = [1, 2, 1, 2, 2, 1, 2, 1, 1, 1, 2, 2, 2, 2, 1, 1];
    const puzzle = { size: 4, givens: answer.map((v, i) => (i === 0 ? v : 0)) };
    const check = (values) => type.check(puzzle, { values, notes: new Array(16).fill(0) });
    const board = (marks) => Array.from({ length: 16 }, (_, i) => marks[i] ?? 0);

    it('決まりどおりの盤は解け、空きが残る盤や1マス違う盤は解けていない', () => {
        expect(check(answer)).toEqual({ solved: true, errors: [] });
        expect(check(answer.map((v, i) => (i === 5 ? 0 : v))).solved).toBe(false);
        expect(check(answer.map((v, i) => (i === 5 ? 3 - v : v))).solved).toBe(false);
    });

    it('3つ続いていなくても、1列に同じ数字が多すぎれば、まちがい（はじめのマスは光らせない）', () => {
        expect(check(board({ 0: 1, 1: 1, 2: 2, 3: 1 })).errors).toEqual([1, 3]);
    });

    it('同じ並びの列は、まちがい', () => {
        const values = board({ 0: 1, 4: 2, 8: 1, 12: 2, 1: 1, 5: 2, 9: 1, 13: 2 });
        expect(check(values).errors).toEqual([1, 4, 5, 8, 9, 12, 13]);
    });

    it('はじめの数字は変えられない', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 2 })).toBe(state);
        expect(type.applyInput(puzzle, state, { type: 'set', cell: 0, value: 0 })).toBe(state);
    });
});
