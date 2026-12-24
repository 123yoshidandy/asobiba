import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByReason, SPECS } from '../public/js/puzzles/letter-sums/logic.js';

describe('文字の計算のロジック', () => {
    it('どの難しさも答えは1つで、理由つきの推理だけで解ける', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (let seed = 1; seed <= 10; seed++) {
                const puzzle = generate(seed, difficulty);
                expect(countSolutions(puzzle, 2).count).toBe(1);
                expect(solvableByReason(puzzle)).toBe(true);
                expect(puzzle.words).toHaveLength(SPECS[difficulty].terms + 1);
                expect(puzzle.glyphs.length).toBeGreaterThanOrEqual(SPECS[difficulty].letters[0]);
            }
        }
    });

    it('SEND+MORE=MONEY は答えが1つ', () => {
        const glyphs = [...'SENDMORY'];
        const { count, solution } = countSolutions({ words: ['SEND', 'MORE', 'MONEY'], glyphs, givens: glyphs.map(() => -1) });
        expect(count).toBe(1);
        expect(solution).toEqual([9, 5, 6, 7, 1, 0, 8, 2]);
    });
});
