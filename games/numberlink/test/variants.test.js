import { describe, it, expect } from 'vitest';
import { generate, countSolutions, layPath, variantSeed, variantOfSeed, BRIDGE_COUNT } from '../public/js/puzzles/numberlink/logic.js';
import numberlink from '../public/js/puzzles/numberlink/index.js';

// 3×3 の真ん中（4）が橋。1 はたて（1-4-7）、2 はよこ（3-4-5）
const cross = { width: 3, height: 3, ends: [[1, 7], [3, 5]], bridges: [4] };

describe('橋の盤', () => {
    it('橋では、たてとよこの線が交差でき、曲がれない', () => {
        expect(layPath([[1, 4, 7], []], 1, [3, 4, 5], cross)).toEqual([[1, 4, 7], [3, 4, 5]]);
        const state = numberlink.applyInput(cross, numberlink.initialState(cross), { type: 'path', pair: 1, cells: [3, 4, 7] });
        expect(state.paths[1]).toEqual([3, 4]);
    });

    it('シードで盤が分かれ、ふだんのシードはふつうの盤', () => {
        expect([0, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard']);
        expect(generate(3, 'easy').bridges).toBeUndefined();
    });

    it.each(['easy', 'normal', 'hard'])('%s：解は1つで、ヒントで最後まで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const puzzle = generate(variantSeed('bridge', n), difficulty);
            expect(puzzle.bridges).toHaveLength(BRIDGE_COUNT[difficulty]);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            let state = numberlink.initialState(puzzle);
            for (let i = 0; i < 300 && !numberlink.check(puzzle, state).solved; i++) state = numberlink.applyInput(puzzle, state, numberlink.hint(puzzle, state).input);
            expect(numberlink.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        }
    });
});
