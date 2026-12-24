import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByReason, clueText, SPECS } from '../public/js/puzzles/house-clues/logic.js';

describe('手がかりの家のロジック', () => {
    it.each(Object.keys(SPECS))('%s：60問とも、答えは1つ（総当たり）で、推理だけで解ける', (difficulty) => {
        for (let seed = 1; seed <= 60; seed++) {
            const puzzle = generate(seed, difficulty);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByReason(puzzle)).toBe(true);
        }
    });

    it('手がかりの文', () => {
        expect(clueText({ t: 'same', a: [0, 0], b: [1, 3] })).toBe('ハルの家は、屋根が黄色です。');
        expect(clueText({ t: 'not', a: [1, 0], b: [0, 1] })).toBe('赤い屋根の家に住んでいるのは、ナツではありません。');
        expect(clueText({ t: 'left', a: [2, 0], b: [3, 0] })).toBe('お茶を飲む人の家は、猫を飼う人の家のすぐ左にあります。');
    });
});
