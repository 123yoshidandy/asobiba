import { describe, expect, it } from 'vitest';
import { HIDDEN_SEED, countSolutions, generate, matchesClue, solveLine } from '../public/js/puzzles/nonogram/logic.js';
import nonogram from '../public/js/puzzles/nonogram/index.js';

describe('数字がかくれた絵', () => {
    it('？は1以上のどんな長さでもよい塊', () => {
        expect(solveLine([0, 0], [-1, -1, -1])).toEqual([1, 0, 1]);
        expect(matchesClue([3], [0])).toBe(true);
        expect(matchesClue([], [0])).toBe(false);
    });

    it('解は1つで、ヒントだけで解ける', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (let k = 0; k < 3; k++) {
                const puzzle = generate(HIDDEN_SEED + k, difficulty);
                expect([...puzzle.rows, ...puzzle.cols].some(clue => clue.includes(0))).toBe(true);
                expect(countSolutions(puzzle).count).toBe(1);
                let state = nonogram.initialState(puzzle);
                for (let step = 0; step < 500 && !nonogram.check(puzzle, state).solved; step++) {
                    state = nonogram.applyInput(puzzle, state, nonogram.hint(puzzle, state).input);
                }
                expect(nonogram.check(puzzle, state).solved).toBe(true);
            }
        }
    });

    it('シードから絵の種類がわかる', () => {
        expect(nonogram.variants.of(nonogram.variants.seed('hidden', 5))).toBe('hidden');
        expect(generate(1, 'easy').hidden).toBeUndefined();
    });
});
