import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/skyscrapers/index.js';
import { countSolutions, variantSeed, variantOfSeed } from '../public/js/puzzles/skyscrapers/logic.js';

describe('空き地の盤', () => {
    it.each(['easy', 'normal', 'hard'])('%s：同じシードから同じ問題。答えは1つで、ヒントで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed('park', n);
            expect(variantOfSeed(seed)).toBe('park');
            const puzzle = type.generate(seed, difficulty);
            expect(type.generate(seed, difficulty)).toEqual(puzzle);
            expect(puzzle.variant).toBe('park');
            expect(countSolutions(puzzle, 2).count).toBe(1);
            let state = type.initialState(puzzle);
            for (let i = 0; i < 100 && !type.check(puzzle, state).solved; i++) state = type.applyInput(puzzle, state, type.hint(puzzle, state).input);
            expect(type.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        }
    });

    it('空き地は数に入らず、後ろを隠さない', () => {
        const none = [0, 0, 0];
        const puzzle = { size: 3, variant: 'park', givens: new Array(9).fill(0), clues: { top: none, bottom: none, left: [2, 0, 0], right: none } };
        const state = (line) => ({ values: [...line, 0, 0, 0, 0, 0, 0], notes: new Array(9).fill(0) });
        expect(type.check(puzzle, state([3, 1, 2])).errors).toEqual([]);
        expect(type.check(puzzle, state([3, 2, 1])).errors).toEqual([0, 1, 2]);
    });

    it('ふだんのシードはふつうの盤で、項目を足さない', () => {
        expect(Object.keys(type.generate(5, 'normal'))).toEqual(['size', 'clues', 'givens']);
    });
});
