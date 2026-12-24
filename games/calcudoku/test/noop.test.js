import { describe, it, expect } from 'vitest';
import { generate, countSolutions, meets, cageLabel, variantSeed, variantOfSeed, HIDDEN_OP, SPECS } from '../public/js/puzzles/calcudoku/logic.js';
import calcudoku from '../public/js/puzzles/calcudoku/index.js';

describe('記号なしの盤', () => {
    it.each(Object.keys(SPECS))('%s：同じシードから同じ問題。記号は出さず、答えは1つで、ヒントで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed('noop', n);
            expect(variantOfSeed(seed)).toBe('noop');
            const puzzle = generate(seed, difficulty);
            expect(generate(seed, difficulty)).toEqual(puzzle);
            expect(puzzle.variant).toBe('noop');
            expect(puzzle.cages.every(c => c.op === (c.cells.length === 1 ? '=' : HIDDEN_OP))).toBe(true);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            let state = calcudoku.initialState(puzzle);
            for (let i = 0; i < 100 && !calcudoku.check(puzzle, state).solved; i++) state = calcudoku.applyInput(puzzle, state, calcudoku.hint(puzzle, state).input);
            expect(calcudoku.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        }
    });

    it('どれかの計算で目標になればよい。見出しは数だけ', () => {
        const cage = { cells: [0, 1], op: HIDDEN_OP, target: 2 };
        for (const values of [[1, 3], [2, 4], [1, 2]]) expect(meets(cage, values)).toBe(true);
        expect(meets(cage, [1, 4])).toBe(false);
        expect(cageLabel(cage)).toBe('2');
    });

    it('ふだんのシードはふつうの盤で、項目を足さない', () => {
        expect(Object.keys(generate(3, 'normal'))).toEqual(['size', 'cages']);
    });
});
