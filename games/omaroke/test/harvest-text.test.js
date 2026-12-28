import { describe, it, expect } from 'vitest';
import { ABILITIES } from '../public/js/data.js';

describe('しゅうかくの説明', () => {
    it('捨てない番も引くと読める', () => {
        expect(ABILITIES.harvest.text).toContain('自分の番の終わりに 1 枚引く');
    });
});
