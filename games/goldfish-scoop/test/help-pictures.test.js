import { describe, it, expect } from 'vitest';
import { paperLeft, KINDS } from '../public/js/game.js';
import { DAMAGES, sampleState } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('紙の見本は、新しい紙と傷んだ紙', () => {
        expect(paperLeft(sampleState(DAMAGES[0]))).toBe(1);
        expect(paperLeft(sampleState(DAMAGES[1]))).toBeCloseTo(0.2);
    });
    it('魚の点は、遊び方の文と同じ', () => {
        expect(Object.values(KINDS).map(k => k.points)).toEqual([1, 2, 3, 5]);
    });
});
