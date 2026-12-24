import { describe, it, expect } from 'vitest';
import { generate, countSolutions, violations, propagate } from '../public/js/puzzles/knight-walk/logic.js';
import { bruteCount } from './brute.js';

describe('騎士の散歩のロジック', () => {
    it('同じ数と、手数の合わない2つは、まちがい', () => {
        const puzzle = { width: 3, height: 3, holes: [4], givens: new Array(9).fill(0) };
        expect(violations(puzzle, [1, 2, 0, 0, 0, 0, 0, 0, 0]).cells).toEqual([0, 1]);
        expect(violations(puzzle, [1, 0, 0, 0, 0, 2, 0, 0, 0]).cells).toEqual([]);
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
            expect(puzzle.givens.every((_, c) => puzzle.holes.includes(c) || propagate(puzzle, null, 1)[c])).toBe(true);
        }
    });
});
