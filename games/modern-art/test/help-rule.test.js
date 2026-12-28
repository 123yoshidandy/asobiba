import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方のダブルの2枚目をほかの人が足す決まり', () => {
    it('書いてある', () => {
        const text = fs.readFileSync(new URL('../public/js/help.js', import.meta.url), 'utf8');
        expect(text).toContain('左の人から順に足せます。足した人が売る人になり');
    });
});
