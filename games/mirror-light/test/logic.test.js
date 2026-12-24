import { describe, it, expect } from 'vitest';
import { generate, solveCells, trace, bounce, SPECS } from '../public/js/puzzles/mirror-light/logic.js';

describe('鏡と宝石のロジック', () => {
    it.each(Object.keys(SPECS))('%s：60問とも、答えは1つで、宝石を全部通る', (difficulty) => {
        for (let seed = 1; seed <= 60; seed++) {
            const puzzle = generate(seed, difficulty);
            const { count, solution } = solveCells(puzzle, 2, Infinity);
            expect(count).toBe(1);
            const { lit } = trace(puzzle, solution);
            expect(puzzle.gems.every(g => lit.has(g))).toBe(true);
        }
    });

    it('鏡の向きと、分かれる鏡', () => {
        expect(bounce(1, 0)).toBe(3);
        expect(bounce(2, 0)).toBe(1);
        const puzzle = { size: 3, source: { cell: 0, dir: 0 }, gems: [], walls: [], mirrors: 0, splitters: 1 };
        const cells = [0, 4, 0, 0, 0, 0, 0, 0, 0];
        expect([...trace(puzzle, cells).lit].sort()).toEqual([0, 1, 2, 4, 7]);
    });
});
