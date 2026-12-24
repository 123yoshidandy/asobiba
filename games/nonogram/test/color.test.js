import { describe, expect, it } from 'vitest';
import { COLOR_SEED, countColorSolutions, generate } from '../public/js/puzzles/nonogram/logic.js';
import nonogram from '../public/js/puzzles/nonogram/index.js';

describe('色つきの絵', () => {
    it('解は1つで、解答を作れる', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (let k = 0; k < 3; k++) {
                const puzzle = generate(COLOR_SEED + k, difficulty);
                expect(puzzle.colors).toBeGreaterThan(1);
                expect(countColorSolutions(puzzle).count).toBe(1);
                expect(nonogram.check(puzzle, nonogram.solve(puzzle).solution).solved).toBe(true);
            }
        }
    });

    it('これまでのシードは白黒のまま', () => {
        expect(generate(1, 'easy').colors).toBeUndefined();
    });
});
