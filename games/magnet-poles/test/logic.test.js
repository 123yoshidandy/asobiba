import { describe, it, expect } from 'vitest';
import { generate, countSolutions, violations, propagate } from '../public/js/puzzles/magnet-poles/logic.js';
import { bruteCount } from './brute.js';

describe('磁石の向きのロジック', () => {
    it('同じ極の隣り合いと、数の多すぎは、まちがい', () => {
        const puzzle = { width: 2, height: 2, pairs: [1, 0, 3, 2], rows: [[0, -1], [-1, -1]], cols: [[-1, -1], [-1, -1]] };
        expect(violations(puzzle, [1, 2, 0, 0]).cells).toEqual([0]);
        expect(violations({ ...puzzle, rows: [[-1, -1], [-1, -1]] }, [1, 2, 1, 2]).cells).toEqual([0, 1, 2, 3]);
    });

    it('どの難しさも、総当たりで数えても答えは1つ', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (let seed = 1; seed <= 20; seed++) expect(bruteCount(generate(seed * 104729, difficulty)), `${difficulty} ${seed}`).toBe(1);
        }
    }, 60000);

    it('やさしいは、基本の手だけで解ける', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const puzzle = generate(seed, 'easy');
            expect(countSolutions(puzzle).count).toBe(1);
            expect(propagate(puzzle, null, 1).every(Boolean)).toBe(true);
        }
    });
});
