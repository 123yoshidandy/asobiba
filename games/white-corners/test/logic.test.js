import { describe, it, expect } from 'vitest';
import { generate, countSolutions, violations, propagate } from '../public/js/puzzles/white-corners/logic.js';
import { bruteCount, isRectangles } from './brute.js';

describe('三角と白い四角のロジック', () => {
    it('点のまわりの判定は、白のかたまりの面積で確かめた結果と同じ', () => {
        const puzzle = { width: 2, height: 2, cells: [-2, -2, -2, -2] };
        for (let n = 0; n < 625; n++) {
            const values = [0, 1, 2, 3].map(i => Math.floor(n / 5 ** i) % 5);
            expect(violations(puzzle, values, true).cells.length === 0, values.join('')).toBe(isRectangles(puzzle, values));
        }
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
            expect(puzzle.cells.every((n, c) => n !== -2 || propagate(puzzle, null, 1)[c])).toBe(true);
        }
    });
});
