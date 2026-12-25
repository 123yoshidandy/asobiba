import { describe, it, expect } from 'vitest';
import { applyCommand, leanOf, powerOf, RULES } from '../public/js/game.js';
import { LEANS, NEXT, sampleState } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('見本の強さは帯の中で、打つと抜ける', () => {
        const state = sampleState(LEANS[0]);
        expect(Math.abs(powerOf(state) - state.blocks[NEXT])).toBeLessThan(RULES.normal.window / 2);
        expect(applyCommand(state, { type: 'release' })).toBe(true);
        expect(state.last.kind).toBe('perfect');
    });
    it('傾きの見本は、緑の中と外', () => {
        expect(Math.abs(leanOf(sampleState(LEANS[0])))).toBeLessThan(0.15);
        expect(Math.abs(leanOf(sampleState(LEANS[1])))).toBeGreaterThan(0.15);
    });
});
