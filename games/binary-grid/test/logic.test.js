import { describe, it, expect } from 'vitest';
import { generate, countSolutions, violations, linePatterns, propagate, SPECS } from '../public/js/puzzles/binary-grid/logic.js';

describe('ゼロイチならべのロジック', () => {
    it('1列の並びは、同じ数で3つ続かないものだけ', () => {
        expect(linePatterns(4)).toHaveLength(6);
        expect(linePatterns(6)).toHaveLength(14);
    });

    it('3つ続き・数の超過・同じ並びの行は、まちがい', () => {
        expect(violations(4, [1, 1, 1, 0, ...new Array(12).fill(0)]).cells).toEqual([0, 1, 2]);
        const twin = [1, 2, 1, 2, 0, 0, 0, 0, 1, 2, 1, 2, 0, 0, 0, 0];
        expect(violations(4, twin).cells).toEqual([0, 1, 2, 3, 8, 9, 10, 11]);
    });

    it('どの難しさも解は1つで、むずかしいは並び方を調べないと解けない', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.size).toBe(spec.size);
                expect(countSolutions(puzzle, 2).count).toBe(1);
            }
        }
        const hard = generate(1, 'hard');
        expect(propagate(hard.size, hard.givens, 2).every(Boolean)).toBe(false);
    });
});
