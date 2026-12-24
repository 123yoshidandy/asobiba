import { describe, it, expect } from 'vitest';
import { generate, solveTiles, flow, rotate, masksOf, SIZES } from '../public/js/puzzles/water-pipes/logic.js';
import waterPipes from '../public/js/puzzles/water-pipes/index.js';

describe('水道管つなぎのロジック', () => {
    it('右に回すと、口は 上→右→下→左 に移る', () => {
        expect(rotate(1, 1)).toBe(2);
        expect(rotate(8, 1)).toBe(1);
        expect(rotate(3, 4)).toBe(3);
    });

    it('壁に向いた口と、合わない口は漏れになる', () => {
        const puzzle = { width: 3, height: 1, source: 0, tiles: [2, 10, 8] };
        expect(flow(puzzle, [2, 10, 8]).leaks).toEqual([]);
        expect(flow(puzzle, [2, 5, 8]).wet).toEqual([true, false, false]);
        expect(flow(puzzle, [2, 5, 8]).leaks).toEqual([[0, 2]]);
    });

    it('どの難しさでも、大きさどおりで、解が1つ', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            for (let seed = 1; seed <= 10; seed++) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.tiles).toHaveLength(size * size);
                const { solutions, complete } = solveTiles(puzzle, { nodeLimit: 100000 });
                expect(complete).toBe(true);
                expect(solutions).toHaveLength(1);
                const state = waterPipes.solve(puzzle).solution;
                expect(flow(puzzle, masksOf(puzzle, state.cells)).leaks).toEqual([]);
            }
        }
    });
});
