import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
const help = readFileSync(new URL('../public/js/help.js', import.meta.url), 'utf8');

describe('港の説明', () => {
    it('置き直しが必須だと分かる', () => {
        expect(help).toContain('必ず置き直す');
        expect(help).not.toContain('置き直せる');
    });
});
