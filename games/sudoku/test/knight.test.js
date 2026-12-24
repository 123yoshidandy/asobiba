import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByLogic, geometry, variantSeed, variantOfSeed, SPECS } from '../public/js/puzzles/sudoku/logic.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';

const knightPairs = (puzzle) => geometry(puzzle).knight.flatMap((list, i) => list.filter(p => p > i).map(p => [i, p]));

describe('桂馬の盤', () => {
    it.each(Object.keys(SPECS))('%s：答えは1つで、ヒントで解け、桂馬の位置に同じ数字がない', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed('knight', n);
            expect(variantOfSeed(seed)).toBe('knight');
            const puzzle = generate(seed, difficulty);
            expect(generate(seed, difficulty)).toEqual(puzzle);
            expect(puzzle.variant).toBe('knight');
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByLogic(puzzle, SPECS[difficulty].level)).toBe(true);
            const answer = countSolutions(puzzle, 1).grid;
            expect(knightPairs(puzzle).filter(([a, b]) => answer[a] === answer[b])).toEqual([]);
            let state = sudoku.initialState(puzzle);
            for (let i = 0; i < 200 && !sudoku.check(puzzle, state).solved; i++) state = sudoku.applyInput(puzzle, state, sudoku.hint(puzzle, state).input);
            expect(sudoku.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        }
    });

    it('桂馬の位置の同じ数字は、間違いになる', () => {
        const puzzle = { size: 9, boxWidth: 3, boxHeight: 3, variant: 'knight', givens: new Array(81).fill(0) };
        const values = new Array(81).fill(0);
        values[0] = 5;
        values[11] = 5; // 1行1列から、桂馬で届く2行3列
        const state = { values, notes: new Array(81).fill(0) };
        expect(sudoku.check(puzzle, state).errors).toEqual([0, 11]);
    });
});
