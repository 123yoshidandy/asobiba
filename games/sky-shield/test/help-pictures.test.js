import { describe, it, expect } from 'vitest';
import { step } from '../public/js/game.js';
import { sampleState } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('爆風の見本の火の玉は、次の刻みで消えて25点', () => {
        const state = sampleState(1);
        step(state);
        expect(state.meteors).toEqual([]);
        expect(state.score).toBe(25);
    });
});
