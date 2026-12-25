import { describe, it, expect } from 'vitest';
import { slides } from '../public/js/touch.js';

describe('指の操作', () => {
    it('横へずらすと走り、上下のはらいや小さなぶれでは走らない', () => {
        expect(slides(20, 3)).toBe(true);
        expect(slides(-20, -10)).toBe(true);
        expect(slides(6, 0)).toBe(false);
        expect(slides(2, -30)).toBe(false);
        expect(slides(10, 24)).toBe(false);
    });
});
