import { describe, it, expect } from 'vitest';
import { generate, countSolutions, violations, propagate } from '../public/js/puzzles/dot-numbers/logic.js';
import { bruteCount } from './brute.js';

describe('白丸と黒丸のロジック', () => {
    it('丸の決まりを破ると、まちがい', () => {
        const puzzle = { size: 2, right: [1, 0, 0, 0], down: [0, 0, 0, 0], givens: [0, 0, 0, 0] };
        expect(violations(puzzle, [1, 2, 0, 0]).cells).toEqual([]);
        expect(violations(puzzle, [0, 0, 1, 2]).cells).toEqual([2, 3]);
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
