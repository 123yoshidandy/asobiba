import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByLogic, geometry, layoutOf, variantSeed, variantOfSeed, SPECS } from '../public/js/puzzles/sudoku/logic.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';

describe.each([['twin', 2, 153, 1], ['ring', 4, 288, 4]])('つながった盤 %s', (variant, boards, cells, shared) => {
    it('角のブロックを共有し、マスは使う所だけ', () => {
        const puzzle = generate(variantSeed(variant, 1), 'normal');
        expect(variantOfSeed(variantSeed(variant, 1))).toBe(variant);
        expect(puzzle.boards).toHaveLength(boards);
        expect(puzzle.givens).toHaveLength(cells);
        expect(layoutOf(puzzle.boards).cells).toHaveLength(cells);
        expect(geometry(puzzle).units.filter(u => u.kind === 'box')).toHaveLength(boards * 9 - shared);
    });

    it.each(Object.keys(SPECS))('%s：答えは1つで、ヒントで解ける', (difficulty) => {
        for (const n of [1, 2]) {
            const puzzle = generate(variantSeed(variant, n), difficulty);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByLogic(puzzle, difficulty === 'hard' ? 2 : 1)).toBe(true);
            let state = sudoku.initialState(puzzle);
            for (let i = 0; i < 400 && !sudoku.check(puzzle, state).solved; i++) state = sudoku.applyInput(puzzle, state, sudoku.hint(puzzle, state).input);
            expect(sudoku.check(puzzle, state).solved).toBe(true);
        }
    });
});
