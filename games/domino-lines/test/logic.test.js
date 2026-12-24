import { describe, it, expect } from 'vitest';
import { generate, countSolutions, deduce, layout, SPECS } from '../public/js/puzzles/domino-lines/logic.js';

describe('ドミノの区切りのロジック', () => {
    it.each(Object.keys(SPECS))('%s：60問とも、答えは1つ（総当たり）で、推理だけで解ける', (difficulty) => {
        for (let seed = 1; seed <= 60; seed++) {
            const puzzle = generate(seed, difficulty);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(deduce(puzzle, SPECS[difficulty].level).solved).toBe(true);
        }
    });

    it('盤の大きさと組の数', () => {
        expect(layout(6).pairs).toBe(28);
        expect(layout(6).w * layout(6).h).toBe(56);
    });
});
