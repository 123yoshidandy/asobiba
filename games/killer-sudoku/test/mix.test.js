import { describe, it, expect } from 'vitest';
import { generate, countSolutions, variantSeed, variantOfSeed, cageCombos, cageValue, MIX_SPECS } from '../public/js/puzzles/killer-sudoku/logic.js';
import killer from '../public/js/puzzles/killer-sudoku/index.js';

describe('計算まぜ', () => {
    it('差・積の値と、入る数字の組', () => {
        expect(cageValue([2, 7], [0, 1], '-')).toBe(5);
        expect(cageValue([2, 7], [0, 1], '*')).toBe(14);
        expect(cageCombos(9, { cells: [0, 1], sum: 14, op: '*' })).toEqual([(1 << 2) | (1 << 7)]);
        expect(variantOfSeed(variantSeed('mix', 3))).toBe('mix');
    });

    it.each(['easy', 'normal', 'hard'])('%s：9×9 で解は1つで、ヒントで最後まで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const puzzle = generate(variantSeed('mix', n), difficulty);
            expect(puzzle.size).toBe(9);
            expect(puzzle.givens.filter(Boolean)).toHaveLength(MIX_SPECS[difficulty].givens);
            expect(puzzle.cages.some(cage => cage.op)).toBe(true);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            let state = killer.initialState(puzzle);
            for (let i = 0; i < 120 && !killer.check(puzzle, state).solved; i++) state = killer.applyInput(puzzle, state, killer.hint(puzzle, state).input);
            expect(killer.check(puzzle, state).solved).toBe(true);
        }
    });
});
