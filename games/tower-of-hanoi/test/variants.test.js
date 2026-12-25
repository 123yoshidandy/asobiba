import { describe, it, expect } from 'vitest';
import towerOfHanoi from '../public/js/puzzles/tower-of-hanoi/index.js';
import { generate, variantSeed, variantOfSeed, optimalMoves, canMove, startStacks } from '../public/js/puzzles/tower-of-hanoi/logic.js';
import { discChoices, seedFor } from '../public/js/disc-picker.js';

describe('盤の種類', () => {
    it('となりの杭へしか移せず、3本の最少は 3^n − 1', () => {
        const puzzle = { pegs: 3, discs: 3, adjacent: true };
        expect(canMove(startStacks(puzzle), 0, 2, puzzle)).toBe(false);
        expect(canMove(startStacks(puzzle), 0, 1, puzzle)).toBe(true);
        const state = towerOfHanoi.initialState(puzzle);
        expect(towerOfHanoi.applyInput(puzzle, state, { from: 0, to: 2 })).toBe(state);
        for (let discs = 1; discs <= 5; discs++) expect(optimalMoves({ pegs: 3, discs, adjacent: true })).toBe(3 ** discs - 1);
        expect(towerOfHanoi.records.key(puzzle)).toBe('3a:3');
    });

    it('枚数の指定は、盤の種類の問題になる。ふだんのシードはふつうの盤', () => {
        expect([0, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard']);
        for (const variant of ['four', 'adjacent']) {
            for (const difficulty of ['easy', 'normal', 'hard']) {
                for (const discs of discChoices(difficulty, variant)) {
                    const seed = seedFor({ [`${difficulty}@${variant}`]: discs }, difficulty, variant);
                    expect(variantOfSeed(seed)).toBe(variant);
                    expect(generate(seed, difficulty).discs).toBe(discs);
                }
            }
        }
    });

    it.each(['four', 'adjacent'])('%s：ヒントで最少手数ちょうどで移せる', (variant) => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(variantSeed(variant, 1), difficulty);
            let state = towerOfHanoi.initialState(puzzle);
            for (let i = 0; i < 1000 && !towerOfHanoi.check(puzzle, state).solved; i++) state = towerOfHanoi.applyInput(puzzle, state, towerOfHanoi.hint(puzzle, state).input);
            expect(state.moves).toHaveLength(optimalMoves(puzzle));
        }
    });
});

describe('磁石の盤', () => {
    it('動かすたびに裏返り、杭の色と下の円盤の色が合うときだけ置ける', () => {
        const puzzle = { pegs: 3, discs: 3, magnetic: true };
        const start = startStacks(puzzle);
        expect(canMove(start, 0, 2, puzzle)).toBe(true); // 裏返ると青
        expect(canMove(start, 0, 1, puzzle)).toBe(true); // 中は空なら、どちらでも
        const state = towerOfHanoi.applyInput(puzzle, towerOfHanoi.initialState(puzzle), { from: 0, to: 2 });
        const again = towerOfHanoi.applyInput(puzzle, state, { from: 2, to: 0 }); // 戻すと赤になって置ける
        expect(again.moves).toHaveLength(2);
    });

    it('最少手数どおりに、ヒントで移せる', () => {
        expect([2, 3, 4, 5].map(discs => optimalMoves({ pegs: 3, discs, magnetic: true }))).toEqual([4, 11, 32, 93]);
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(variantSeed('magnetic', 1), difficulty);
            expect(puzzle.magnetic).toBe(true);
            let state = towerOfHanoi.initialState(puzzle);
            for (let i = 0; i < 200 && !towerOfHanoi.check(puzzle, state).solved; i++) state = towerOfHanoi.applyInput(puzzle, state, towerOfHanoi.hint(puzzle, state).input);
            expect(state.moves).toHaveLength(optimalMoves(puzzle));
            expect(towerOfHanoi.records.key(puzzle)).toBe(`${puzzle.pegs}m:${puzzle.discs}`);
        }
    });
});
