import { describe, expect, it } from 'vitest';
import { PICTURE_SEED, generate } from '../public/js/puzzles/sliding-puzzle/logic.js';

describe('絵をそろえる', () => {
    it('絵のシードには絵の番号が付き、これまでのシードには付かない', () => {
        expect([0, 1, 2, 3].map(k => generate(PICTURE_SEED + k, 'easy').art).sort()).toEqual([0, 1, 2, 3]);
        expect(generate(1, 'easy').art).toBeUndefined();
    });
});
