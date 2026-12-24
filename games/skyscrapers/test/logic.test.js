import { describe, it, expect } from 'vitest';
import { generate, countSolutions, visible, violations, SPECS } from '../public/js/puzzles/skyscrapers/logic.js';

describe('ビルの見える数のロジック', () => {
    it('見えるビルの数', () => {
        expect(visible([1, 2, 3, 4])).toBe(4);
        expect(visible([2, 1, 4, 3])).toBe(2);
        expect(visible([4, 1, 2, 3])).toBe(1);
    });

    it('同じ高さと、外の数字に合わない列は、まちがい', () => {
        const puzzle = { size: 4, clues: { top: [0, 0, 0, 0], bottom: [0, 0, 0, 0], left: [3, 0, 0, 0], right: [0, 0, 0, 0] } };
        expect(violations(puzzle, [4, 1, 2, 3, ...new Array(12).fill(0)]).cells).toEqual([0, 1, 2, 3]);
        expect(violations(puzzle, [0, 0, 0, 0, 2, 2, ...new Array(10).fill(0)]).cells).toEqual([4, 5]);
    });

    it('どの難しさも解は1つ', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.size).toBe(spec.size);
                expect(countSolutions(puzzle, 2).count).toBe(1);
            }
        }
    });
});
