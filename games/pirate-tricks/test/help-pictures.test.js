import { describe, it, expect } from 'vitest';
import { winnerIndex, bonusOf, roundPoints } from '../public/js/game.js';
import { BEATS, TRICK, SCORE } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('左の札は、どちらを先に出しても勝つ', () => {
        for (const [a, b] of BEATS) {
            expect(winnerIndex([{ seat: 0, card: a }, { seat: 1, card: b }])).toBe(0);
            expect(winnerIndex([{ seat: 0, card: b }, { seat: 1, card: a }])).toBe(1);
        }
    });

    it('点の例は、人魚が取って80点', () => {
        expect(TRICK[winnerIndex(TRICK)].card).toBe('M1');
        expect(roundPoints(SCORE.bid, SCORE.won, SCORE.round, bonusOf(TRICK))).toBe(80);
    });
});
