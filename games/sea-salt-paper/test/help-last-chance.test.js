import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方のラストチャンス', () => {
    it('公開した手札は取れないと書いてある', () => {
        const text = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
        expect(text).toContain('手札は公開され、サメと泳ぐ人で取れません');
    });
});
