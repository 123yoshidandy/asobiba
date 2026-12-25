import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByLogic, geometry, variantSeed, variantOfSeed, HYPER_WINDOWS, SPECS } from '../public/js/puzzles/sudoku/logic.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';

describe('ハイパーの盤', () => {
    it.each(Object.keys(SPECS))('%s：9×9 で答えは1つ。ヒントで解け、4つの色の枠にも 1〜9', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed('hyper', n);
            expect(variantOfSeed(seed)).toBe('hyper');
            const puzzle = generate(seed, difficulty);
            expect(generate(seed, difficulty)).toEqual(puzzle);
            expect([puzzle.variant, puzzle.size]).toEqual(['hyper', 9]);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByLogic(puzzle, SPECS[difficulty].level)).toBe(true);
            const windows = geometry(puzzle).units.filter(u => u.kind === 'window');
            expect(windows).toHaveLength(HYPER_WINDOWS.length);
            const answer = countSolutions(puzzle, 1).grid;
            for (const { cells } of windows) expect(new Set(cells.map(c => answer[c])).size).toBe(9);
            let state = sudoku.initialState(puzzle);
            for (let i = 0; i < 200 && !sudoku.check(puzzle, state).solved; i++) state = sudoku.applyInput(puzzle, state, sudoku.hint(puzzle, state).input);
            expect(sudoku.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        }
    });

    it('色の枠の中の同じ数字は、間違いになる', () => {
        const puzzle = { size: 9, boxWidth: 3, boxHeight: 3, variant: 'hyper', givens: new Array(81).fill(0) };
        const values = new Array(81).fill(0);
        values[10] = 5;
        values[30] = 5; // 行・列・ブロックは違うが、左上の枠が同じ
        expect(sudoku.check(puzzle, { values, notes: new Array(81).fill(0) }).errors).toEqual([10, 30]);
        expect(HYPER_WINDOWS[0]).toEqual([1, 1]);
    });
});
