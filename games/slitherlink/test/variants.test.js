import { test, expect } from 'vitest';
import { generate, countSolutions, geometryOf, variantSeed, variantOfSeed } from '../public/js/puzzles/slitherlink/logic.js';
import slitherlink from '../public/js/puzzles/slitherlink/index.js';

test('ふだんのシードは四角の盤で、項目を足さない', () => {
    expect([0, 2 ** 31, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['square', 'square', 'square']);
    expect(Object.keys(generate(3, 'normal'))).toEqual(['width', 'height', 'clues']);
});

test.each(['hex', 'tri'])('%s の盤：同じシードから同じ問題。解は1つで、ヒントで解ける', (shape) => {
    for (const difficulty of ['easy', 'normal', 'hard']) {
        const seed = variantSeed(shape, 3);
        const puzzle = generate(seed, difficulty);
        expect(generate(seed, difficulty)).toEqual(puzzle);
        expect(puzzle.shape).toBe(shape);
        expect(puzzle.clues).toHaveLength(geometryOf(puzzle).cellEdges.length);
        expect(countSolutions(puzzle, 2).count).toBe(1);
        let state = slitherlink.initialState(puzzle);
        for (let i = 0; i < 300 && !slitherlink.check(puzzle, state).solved; i++) state = slitherlink.applyInput(puzzle, state, slitherlink.hint(puzzle, state).input);
        expect(slitherlink.check(puzzle, state).solved).toBe(true);
    }
});
