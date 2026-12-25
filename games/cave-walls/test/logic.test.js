import { describe, it, expect } from 'vitest';
import caveWalls from '../public/js/puzzles/cave-walls/index.js';
import { SPECS, OPEN, ROCK, sight, gridOf, solveGrid, countSolutions } from '../public/js/puzzles/cave-walls/logic.js';

const small = { width: 3, height: 3, numbers: [3, 0, 0, 0, 0, 0, 0, 0, 3] };

describe('どうくつ見通しの決まり', () => {
    it('数字は、自分を含めて岩にぶつかるまでの洞窟を数える', () => {
        const grid = gridOf(small).map(v => (v === OPEN ? OPEN : OPEN));
        grid[2] = ROCK;
        expect(sight(small, grid, 0).known).toBe(4);
        grid[6] = ROCK;
        expect(sight(small, grid, 0).known).toBe(3);
    });

    it('真ん中の岩は端につながらないので、解けたことにならない', () => {
        expect(caveWalls.check(small, { cells: [0, 2, 0, 2, 1, 2, 0, 2, 0] })).toEqual({ solved: false, errors: [4] });
    });

    it.each(['easy', 'normal', 'hard'])('%s はその段階の理屈が要り、答えが1つ', (difficulty) => {
        const { level, width, height } = SPECS[difficulty];
        for (const seed of [1, 2, 3, 4, 5]) {
            const puzzle = caveWalls.generate(seed, difficulty);
            expect([puzzle.width, puzzle.height]).toEqual([width, height]);
            expect(solveGrid(puzzle, level).solved).toBe(true);
            if (level > 1) expect(solveGrid(puzzle, level - 1).solved).toBe(false);
            expect(countSolutions(puzzle).count).toBe(1);
        }
    });
});
