import { describe, it, expect } from 'vitest';
import * as Board from '../public/js/board.js';

describe('増兵の下見の案内', () => {
    const ctx = (amount, to) => ({ view: { phase: 'place', reserve: 7 }, can: true, sel: { from: null, to, amount }, who: () => '' });

    it('下見の前は、残りの数を出す', () => {
        expect(Board.message(ctx(5, null))).toBe('置く領地を押す（残り7人）');
    });

    it('下見中は、置く数を出す（全部は残り全部）', () => {
        expect(Board.message(ctx(5, 0))).toContain('に5人置く');
        expect(Board.message(ctx(0, 0))).toContain('に7人置く');
    });
});
