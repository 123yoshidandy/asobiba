import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方の同点の決め方', () => {
    it('家並みの数も同じときの決め方が書いてある', () => {
        const text = fs.readFileSync(new URL('../public/js/help.js', import.meta.url), 'utf8');
        expect(text).toContain('1軒の家並みから大きさの順に、数の多い人の勝ちです');
    });
});
