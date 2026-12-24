import { describe, it, expect } from 'vitest';
import { generate, countSolutions, geometry, variantSeed, variantOfSeed, WRAP_SIZES } from '../public/js/puzzles/masyu/logic.js';
import masyu from '../public/js/puzzles/masyu/index.js';

describe('つながった盤', () => {
    it('どのマスからも4方向へ辺が出て、端の辺は反対側につながる', () => {
        const geo = geometry(4, 4, true);
        expect(geo.edgeCount).toBe(32);
        expect(geo.cellEdges.every(edges => edges.every(e => e >= 0))).toBe(true);
        expect(geo.edgeEnds[geo.cellEdges[0][3]]).toEqual([3, 0]);
        expect(geo.next[0][0]).toBe(12);
    });

    it('シードで盤が分かれ、ふだんのシードはふつうの盤', () => {
        expect([0, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard']);
        expect(generate(3, 'easy').wrap).toBeUndefined();
    });

    it.each(['easy', 'normal', 'hard'])('%s：解は1つで、ヒントで最後まで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const puzzle = generate(variantSeed('wrap', n), difficulty);
            expect([puzzle.wrap, puzzle.width]).toEqual([true, WRAP_SIZES[difficulty]]);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            let state = masyu.initialState(puzzle);
            for (let i = 0; i < 300 && !masyu.check(puzzle, state).solved; i++) state = masyu.applyInput(puzzle, state, masyu.hint(puzzle, state).input);
            expect(masyu.check(puzzle, state).solved).toBe(true);
        }
    });
});
