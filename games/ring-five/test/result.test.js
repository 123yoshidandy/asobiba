import { describe, it, expect } from 'vitest';
import { resultScore } from '../public/js/board-view.js';

describe('結果の内訳', () => {
    it('取り除いた輪の数を出し、時間切れでは出さない', () => {
        expect(resultScore({ reason: 'score', state: { removed: [2, 1] } })).toEqual([2, 1]);
        expect(resultScore({ reason: 'timeout', state: { removed: [2, 1] } })).toBeNull();
    });
});
