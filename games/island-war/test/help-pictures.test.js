import { describe, it, expect } from 'vitest';
import { NEIGHBORS, SEA } from '../public/js/map.js';
import { FROM, TO, DICE, compare } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('例の2つの領地は、船の道でつながる', () => {
        expect(NEIGHBORS[FROM]).toContain(TO);
        expect(SEA).toContainEqual([FROM, TO]);
    });

    it('目の比べ方は、同じ目なら守りの勝ち', () => {
        expect(compare(DICE).map(p => p.attWins)).toEqual([true, false]);
    });
});
