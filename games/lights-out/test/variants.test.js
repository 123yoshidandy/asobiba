import { describe, it, expect } from 'vitest';
import { generate, lightsOf, minSolution, isOff, cellCount, affected, variantSeed, variantOfSeed } from '../public/js/puzzles/lights-out/logic.js';
import lightsOut from '../public/js/puzzles/lights-out/index.js';

describe('盤の種類', () => {
    it('シードで盤が分かれ、ふだんのシードはふつうの盤', () => {
        expect([0, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard']);
        expect(Object.keys(generate(3, 'normal'))).toEqual(['size', 'lights']);
    });

    it('3段階は押すたびに1段ずつ進み、3回で元に戻る。六角は周りの6つも反転する', () => {
        const three = { size: 3, levels: 3, lights: new Array(9).fill(0) };
        let state = lightsOut.initialState(three);
        for (const level of [1, 2, 0]) {
            state = lightsOut.applyInput(three, state, { cell: 4 });
            expect(lightsOf(three, state.presses)[4]).toBe(level);
        }
        const hex = { size: 3, shape: 'hex', lights: new Array(19).fill(0) };
        expect(affected(hex, 9)).toHaveLength(7);
        expect(affected(hex, 0)).toHaveLength(4);
    });

    it.each(['three', 'hex'])('%s：最少の解は1つで、ヒントで最少手数ちょうどで解ける', (variant) => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (const n of [1, 2, 3]) {
                const puzzle = generate(variantSeed(variant, n), difficulty);
                expect(puzzle.lights).toHaveLength(cellCount(puzzle));
                expect(isOff(puzzle.lights)).toBe(false);
                const best = minSolution(puzzle, puzzle.lights);
                expect(best.count).toBe(1);
                let state = lightsOut.initialState(puzzle);
                for (let i = 0; i < best.weight; i++) state = lightsOut.applyInput(puzzle, state, lightsOut.hint(puzzle, state).input);
                expect(lightsOut.check(puzzle, state).solved).toBe(true);
                expect(lightsOut.records.measure(puzzle, state)).toEqual([best.weight, 0]);
                expect(lightsOut.records.key(puzzle)).not.toMatch(/^\d+$/);
            }
        }
    });
});
