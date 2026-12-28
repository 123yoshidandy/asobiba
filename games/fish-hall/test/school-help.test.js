import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方の群れと種類の点', () => {
    it('食べた魚で数えることが書いてある', () => {
        const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
        expect(html).toContain('同じ魚が3匹食べると+3、食べた魚が4種類以上でも+3');
    });
});
