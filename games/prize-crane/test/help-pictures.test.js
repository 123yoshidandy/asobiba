import { describe, it, expect } from 'vitest';
import { gripAt } from '../public/js/game.js';
import { OFFSETS, sampleState } from '../public/js/help-pictures.js';

const ratio = (offset) => {
    const state = sampleState(offset);
    return gripAt(state, state.claw.x, state.claw.y).ratio;
};

describe('遊び方の図', () => {
    it('重心の真上は最後まで持てて、ずれると途中で滑る', () => {
        expect(ratio(OFFSETS[0])).toBeGreaterThanOrEqual(1);
        expect(ratio(OFFSETS[1])).toBeGreaterThanOrEqual(0.4);
        expect(ratio(OFFSETS[1])).toBeLessThan(1);
    });
});
