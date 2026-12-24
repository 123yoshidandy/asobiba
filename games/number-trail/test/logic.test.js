import { describe, it, expect } from 'vitest';
import { generate, countSolutions, violations, distance, SPECS } from '../public/js/puzzles/number-trail/logic.js';

describe('数字の道のロジック', () => {
    it('斜めもとなり', () => {
        expect(distance(5, 0, 6)).toBe(1);
        expect(distance(5, 0, 2)).toBe(2);
    });

    it('同じ数と、数の差より離れた2つは、まちがい', () => {
        expect(violations(3, [1, 0, 2, 0, 0, 0, 0, 0, 0]).cells).toEqual([0, 2]);
        expect(violations(3, [1, 1, 0, 0, 0, 0, 0, 0, 0]).cells).toEqual([0, 1]);
        expect(violations(3, [1, 2, 3, 0, 0, 0, 0, 0, 0]).cells).toEqual([]);
    });

    it('1と最後の数は見えていて、解は1つの道になる', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                const n = spec.size * spec.size;
                expect(puzzle.givens).toContain(1);
                expect(puzzle.givens).toContain(n);
                const { count, solution } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                for (let k = 1; k < n; k++) expect(distance(spec.size, solution.indexOf(k), solution.indexOf(k + 1))).toBe(1);
            }
        }
    });
});
