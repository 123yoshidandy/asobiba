import { describe, it, expect } from 'vitest';
import { legalCards, winnerIndex } from '../public/js/game.js';
import { POINT_CARDS, LEAD, HAND } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('点のある札は11枚', () => {
        expect(POINT_CARDS).toHaveLength(11);
    });

    it('出し方の例は、切り札だけが出せて勝つ', () => {
        const trick = [{ seat: 0, card: LEAD }];
        expect(legalCards(HAND, trick)).toEqual(['H3']);
        expect(winnerIndex([...trick, { seat: 1, card: 'H3' }])).toBe(1);
    });
});
