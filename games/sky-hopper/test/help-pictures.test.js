import { describe, it, expect } from 'vitest';
import { platformX, W } from '../public/js/game.js';
import { KINDS } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('足場の見本は、どれも真ん中に描く', () => {
        for (const { platform } of KINDS) expect(platformX(platform, 0)).toBe(W / 2);
    });
});
