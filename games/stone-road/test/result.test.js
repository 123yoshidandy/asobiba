import { describe, it, expect } from 'vitest';
import { resultScore } from '../public/js/board-view.js';
import { createState } from '../public/js/rules.js';

describe('結果の内訳', () => {
    it('寝石の数で決まったときだけ、数を出す', () => {
        const state = createState(5);
        expect(resultScore({ reason: 'flats', state })).toEqual([0, 0]);
        expect(resultScore({ reason: 'road', state })).toBeNull();
    });
});
