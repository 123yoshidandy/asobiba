import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/yukon/index.js';
import { canMove, startBoard, variantSeed, variantOfSeed } from '../public/js/puzzles/yukon/logic.js';

describe('ロシアン・ソリティア', () => {
    // ♠7 の列、♠6 の列、♥6 の列
    const base = { ranks: 8, columns: [[6], [5], [18]], down: [0, 0, 0] };

    it('同じマークで1つ大きい札の上にだけ重ねる。ユーコンは色違い', () => {
        const russian = { ...base, suit: true };
        expect(canMove(russian, startBoard(russian), 1, 0, 0)).toBe(true);
        expect(canMove(russian, startBoard(russian), 2, 0, 0)).toBe(false);
        expect(canMove(base, startBoard(base), 1, 0, 0)).toBe(false);
        expect(canMove(base, startBoard(base), 2, 0, 0)).toBe(true);
    });

    it('シードで重ね方が決まり、どの難しさも解ける配りが出る', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (let seed = 1; seed <= 4; seed++) {
                const puzzle = type.generate(variantSeed('russian', seed), difficulty);
                expect(puzzle.suit).toBe(true);
                expect(type.check(puzzle, type.solve(puzzle).solution).solved).toBe(true);
            }
        }
        expect(variantOfSeed(variantSeed('russian', 5))).toBe('russian');
        expect(variantOfSeed(5)).toBe('standard');
        expect(type.generate(5, 'normal').suit).toBe(undefined);
    });

    it('記録の鍵が、ユーコンと分かれる', () => {
        const puzzle = type.generate(3, 'easy');
        expect(type.records.key({ ...puzzle, suit: true }) === type.records.key(puzzle)).toBe(false);
    });
});
