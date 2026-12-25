import { describe, it, expect } from 'vitest';
import { frames } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('例の転がし方は、落ちずに穴に立つ', () => {
        const { list } = frames();
        expect(list.slice(1).every(f => !f.fell)).toBe(true);
        expect(list.at(-1).win).toBe(true);
    });
});
