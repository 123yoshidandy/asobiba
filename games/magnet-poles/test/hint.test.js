import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/magnet-poles/index.js';

describe('磁石の向きのヒント', () => {
    it('どの手も、そのマスに何を入れるかを文で言う', () => {
        for (let seed = 1; seed <= 10; seed++) {
            const puzzle = type.generate(seed, 'normal');
            let state = type.initialState(puzzle);
            for (let n = 0; n < 100 && !type.check(puzzle, state).solved; n++) {
                const hint = type.hint(puzzle, state);
                expect(hint.message).toContain(`このマスは${['＋', '−', '磁石なし'][hint.input.value - 1]}`);
                state = type.applyInput(puzzle, state, hint.input);
            }
            expect(type.check(puzzle, state).solved).toBe(true);
        }
    });
});
