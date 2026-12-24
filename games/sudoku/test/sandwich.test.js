import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByLogic, variantSeed, variantOfSeed, SPECS } from '../public/js/puzzles/sudoku/logic.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';

const solveByHints = (puzzle) => {
    let state = sudoku.initialState(puzzle);
    for (let i = 0; i < 200 && !sudoku.check(puzzle, state).solved; i++) state = sudoku.applyInput(puzzle, state, sudoku.hint(puzzle, state).input);
    return sudoku.check(puzzle, state);
};

describe.each(['sandwich', 'nonconsecutive'])('%s の盤', (variant) => {
    it.each(Object.keys(SPECS))('%s：同じシードから同じ問題。答えは1つで、ヒントで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed(variant, n);
            expect(variantOfSeed(seed)).toBe(variant);
            const puzzle = generate(seed, difficulty);
            expect(generate(seed, difficulty)).toEqual(puzzle);
            expect(puzzle.variant).toBe(variant);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByLogic(puzzle, SPECS[difficulty].level)).toBe(true);
            expect(solveByHints(puzzle)).toEqual({ solved: true, errors: [] });
        }
    });
});

describe('決まりに反する数字', () => {
    const empty = (more) => ({ size: 9, boxWidth: 3, boxHeight: 3, givens: new Array(81).fill(0), ...more });
    const state = (entries) => {
        const values = new Array(81).fill(0);
        for (const [i, d] of entries) values[i] = d;
        return { values, notes: new Array(81).fill(0) };
    };

    it('はさみ和：1 と 9 の間の合計が違えば、間違いになる', () => {
        const sums = new Array(9).fill(0);
        const puzzle = empty({ variant: 'sandwich', sandwich: { rows: [5, ...sums.slice(1)], cols: sums } });
        expect(sudoku.check(puzzle, state([[0, 1], [1, 5], [2, 9]])).errors).toEqual([]);
        expect(sudoku.check(puzzle, state([[0, 9], [1, 4], [2, 1]])).errors).toEqual([0, 1, 2]);
    });

    it('非連続：たて・よこの1つ違いは間違い。ななめはかまわない', () => {
        const puzzle = empty({ variant: 'nonconsecutive' });
        expect(sudoku.check(puzzle, state([[0, 3], [1, 4]])).errors).toEqual([0, 1]);
        expect(sudoku.check(puzzle, state([[0, 3], [10, 4]])).errors).toEqual([]);
    });
});
