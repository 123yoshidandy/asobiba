import { describe, it, expect } from 'vitest';
import { generate, countSolutions, variantSeed, variantOfSeed, SIX_SPECS } from '../public/js/puzzles/killer-sudoku/logic.js';
import killer from '../public/js/puzzles/killer-sudoku/index.js';

describe('6×6 の短い盤', () => {
    it('シードで大きさが分かれ、ふだんのシードはふつうの大きさ', () => {
        expect([0, 1, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard', 'standard']);
        expect(variantOfSeed(variantSeed('six', 7))).toBe('six');
        expect(generate(7, 'normal').size).toBe(9);
    });

    it.each(['easy', 'normal', 'hard'])('%s：解は1つで、ヒントで最後まで解ける', (difficulty) => {
        for (const n of [1, 2, 3, 4]) {
            const puzzle = generate(variantSeed('six', n), difficulty);
            expect(puzzle.size).toBe(6);
            expect(puzzle.givens.filter(Boolean)).toHaveLength(SIX_SPECS[difficulty].givens);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            let state = killer.initialState(puzzle);
            for (let i = 0; i < 80 && !killer.check(puzzle, state).solved; i++) state = killer.applyInput(puzzle, state, killer.hint(puzzle, state).input);
            expect(killer.check(puzzle, state).solved).toBe(true);
        }
    });
});
