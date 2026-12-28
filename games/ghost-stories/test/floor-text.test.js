import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const help = readFileSync(new URL('../public/js/help.js', import.meta.url), 'utf8');

describe('下限の説明', () => {
    it('抵抗とダイスの数が1より減らないことを遊び方に書く', () => {
        expect(help).toContain('1より減りません');
        expect(help).toContain('1個は残ります');
    });
});
