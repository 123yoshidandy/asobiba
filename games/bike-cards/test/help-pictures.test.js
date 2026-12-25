import { describe, it, expect } from 'vitest';
import { moveOf, exhausted } from '../public/js/game.js';
import { afterSlip, HILL, DOWN } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('追い風で後ろの2台が進み、先頭だけが疲れる', () => {
        const after = afterSlip();
        expect(after.map(r => r.pos)).toEqual([2, 3, 4]);
        expect(exhausted(after).map(r => r.mark)).toEqual(['C']);
    });

    it('坂の例は、どちらも5マス', () => {
        for (const e of [HILL, DOWN]) expect(moveOf(e.road, e.from, e.card)).toBe(5);
    });
});
