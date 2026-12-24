import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/letter-sums/index.js';

// 小さい手作りの盤で、遊び方の決まりを確かめる
describe('文字の計算の決まり', () => {
    // あ＋い＝うえ（7＋5＝12）。え だけがはじめから分かる
    const puzzle = { words: ['あ', 'い', 'うえ'], glyphs: ['あ', 'い', 'う', 'え'], givens: [-1, -1, -1, 2] };
    const check = (values) => type.check(puzzle, { values, elim: [0, 0, 0, 0] });

    it('正しい数字なら解け、途中や1つ違う数字は解けていない', () => {
        expect(check([7, 5, 1, 2])).toEqual({ solved: true, errors: [] });
        expect(check([7, -1, 1, 2]).solved).toBe(false);
        expect(check([7, 4, 1, 2]).solved).toBe(false);
    });

    it('違う文字に同じ数字・合わない位・余る繰り上がり・先頭の0 は、まちがい', () => {
        expect(check([7, 6, 1, 2]).errors).toEqual([0, 1, 3]);
        const carry = { words: ['あ', 'い', 'う'], glyphs: ['あ', 'い', 'う'], givens: [-1, -1, -1] };
        expect(type.check(carry, { values: [5, 5, -1], elim: [0, 0, 0] }).errors).toEqual([0, 1]);
        expect(type.check(carry, { values: [7, 5, 2], elim: [0, 0, 0] })).toEqual({ solved: false, errors: [0, 1, 2] });
        expect(check([4, 5, 0, 9]).errors).toContain(2);
    });

    it('はじめから分かる数字は、書き換えも候補の消し込みもできない', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { type: 'set', letter: 3, value: 8 })).toBe(state);
        expect(type.applyInput(puzzle, state, { type: 'elim', letter: 3, mask: 4, on: true })).toBe(state);
    });
});
