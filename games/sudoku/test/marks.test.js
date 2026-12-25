import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByLogic, variantSeed, variantOfSeed, SPECS } from '../public/js/puzzles/sudoku/logic.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';

const solve = (puzzle) => countSolutions(puzzle, 1).grid;

describe.each(['xv', 'kropki', 'parity'])('%s の盤', (variant) => {
    it.each(Object.keys(SPECS))('%s：同じシードから同じ問題。答えは1つで、ヒントで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed(variant, n);
            expect(variantOfSeed(seed)).toBe(variant);
            const puzzle = generate(seed, difficulty);
            expect(generate(seed, difficulty)).toEqual(puzzle);
            expect(puzzle.variant).toBe(variant);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByLogic(puzzle, SPECS[difficulty].level)).toBe(true);
            let state = sudoku.initialState(puzzle);
            for (let i = 0; i < 200 && !sudoku.check(puzzle, state).solved; i++) state = sudoku.applyInput(puzzle, state, sudoku.hint(puzzle, state).input);
            expect(sudoku.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        }
    });
});

describe('印の決まり', () => {
    it('XV とクロプキは、印のある隣も印のない隣も決まりどおり', () => {
        const relations = {
            xv: (d, e) => (d + e === 5 ? ['V'] : d + e === 10 ? ['X'] : []),
            kropki: (d, e) => [...(Math.abs(d - e) === 1 ? ['w'] : []), ...(d === 2 * e || e === 2 * d ? ['b'] : [])]
        };
        for (const [variant, rule] of Object.entries(relations)) {
            const puzzle = generate(variantSeed(variant, 11), 'normal');
            const grid = solve(puzzle);
            const marks = new Map((puzzle.xv ?? puzzle.dots).map(([a, b, m]) => [a + ',' + b, m]));
            for (let a = 0; a < 81; a++) {
                for (const b of [a % 9 < 8 ? a + 1 : -1, a + 9]) {
                    if (b < 0 || b >= 81) continue;
                    const found = rule(grid[a], grid[b]);
                    if (marks.has(a + ',' + b)) expect(found).toContain(marks.get(a + ',' + b));
                    else expect(found).toEqual([]);
                }
            }
        }
    });

    it('偶奇の印に合わない数字は間違い。候補は印に合うものだけ書く', () => {
        const puzzle = generate(variantSeed('parity', 4), 'normal');
        const cell = puzzle.parity.findIndex((mark, i) => mark && !puzzle.givens[i]);
        const answer = solve(puzzle)[cell];
        expect(answer % 2).toBe(puzzle.parity[cell] === 1 ? 1 : 0);
        const state = sudoku.initialState(puzzle);
        const wrong = sudoku.applyInput(puzzle, state, { type: 'set', cell, value: answer > 2 ? answer - 1 : answer + 1 });
        expect(sudoku.check(puzzle, wrong).errors).toContain(cell);
        const notes = sudoku.applyInput(puzzle, state, { type: 'fill' }).notes[cell];
        for (let d = 1; d <= 9; d++) if (notes & (1 << d)) expect(d % 2).toBe(answer % 2);
    });
});
