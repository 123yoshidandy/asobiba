import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方の上がりの札の効果', () => {
    it('書いてある', () => {
        const text = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
        expect(text).toContain('上がりの札にした7・休み札の効果はありません');
    });
});
