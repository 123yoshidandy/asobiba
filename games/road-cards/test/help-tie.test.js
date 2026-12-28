import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方の同点の決め方', () => {
    it('書いてある', () => {
        const text = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
        expect(text).toContain('同じ距離なら、勝ちを分け合います。');
    });
});
