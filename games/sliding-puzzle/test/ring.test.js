import { describe, expect, it } from 'vitest';
import { RING_SEED, generate } from '../public/js/puzzles/sliding-puzzle/logic.js';
import { validRing, ringAfter, ringPath, isRingGoal, codeOf } from '../public/js/puzzles/sliding-puzzle/ring.js';
import slidingPuzzle from '../public/js/puzzles/sliding-puzzle/index.js';

describe('輪ずらし', () => {
    it.each(['easy', 'normal', 'hard'])('%s：出す並びは必ず解け、ヒントを当て続けると完成する', (difficulty) => {
        for (let k = 0; k < 5; k++) {
            const puzzle = generate(RING_SEED + k, difficulty);
            expect(validRing(puzzle)).toBe(true);
            expect(isRingGoal(ringAfter(puzzle, ringPath(puzzle.size, puzzle.tiles)))).toBe(true);
            let state = { moves: [] };
            for (let i = 0; i < 2000 && !slidingPuzzle.check(puzzle, state).solved; i++) state = slidingPuzzle.applyInput(puzzle, state, slidingPuzzle.hint(puzzle, state).input);
            expect(slidingPuzzle.check(puzzle, state).solved).toBe(true);
        }
    });

    it('端の札は反対側に出て、合わない入力は変えない', () => {
        const puzzle = generate(RING_SEED, 'easy');
        const state = slidingPuzzle.applyInput(puzzle, { moves: [] }, { shift: codeOf(3, 0, 0, 1), times: 1 });
        expect(ringAfter(puzzle, state.moves).slice(0, 3)).toEqual([puzzle.tiles[2], puzzle.tiles[0], puzzle.tiles[1]]);
        expect(slidingPuzzle.applyInput(puzzle, state, { shift: 99, times: 1 })).toBe(state);
        expect(slidingPuzzle.applyInput(puzzle, state, { cell: 0 })).toBe(state);
    });

    it('これまでのシードの問題は変わらない', () => {
        expect(generate(1, 'easy').ring).toBeUndefined();
        expect(generate(1, 'easy').tiles).toContain(0);
    });
});
