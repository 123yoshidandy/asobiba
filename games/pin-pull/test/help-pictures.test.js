import { describe, it, expect } from 'vitest';
import { states } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('例は、続けられる抜き方と失敗する抜き方', () => {
        const { before, after, miss } = states();
        expect(before.log).toEqual([]);
        expect(after.failed).toBeNull();
        expect(miss.failed).toBe('wrong');
    });
});
