import { describe, it, expect } from 'vitest';
import nonogram from '../public/js/puzzles/nonogram/index.js';
import { countMosaicSolutions } from '../public/js/puzzles/nonogram/mosaic.js';

describe('モザイク絵', () => {
    it.each(['easy', 'normal', 'hard'])('%s：同じシードから同じ問題。答えは1つで、ヒントで解ける', (difficulty) => {
        const seed = nonogram.variants.seed('mosaic', 7);
        expect(nonogram.variants.of(seed)).toBe('mosaic');
        const puzzle = nonogram.generate(seed, difficulty);
        expect(nonogram.generate(seed, difficulty)).toEqual(puzzle);
        expect(countMosaicSolutions(puzzle, 2).count).toBe(1);
        let state = nonogram.initialState(puzzle);
        for (let i = 0; i < 500 && !nonogram.check(puzzle, state).solved; i++) state = nonogram.applyInput(puzzle, state, nonogram.hint(puzzle, state).input);
        expect(nonogram.check(puzzle, state)).toEqual({ solved: true, errors: [] });
    });

    it('数字は、そのマスと周りで塗る数。合わせられなくなった数字を示す', () => {
        const puzzle = { width: 2, height: 2, around: [1, null, null, null] };
        expect(nonogram.check(puzzle, { cells: [1, 0, 0, 0] })).toEqual({ solved: true, errors: [] });
        expect(nonogram.check(puzzle, { cells: [1, 1, 0, 0] }).errors).toEqual([{ kind: 'clue', index: 0 }]);
    });
});
