import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方の金平糖', () => {
    it('金平糖どうしと、巻き込まれたときの働きが書いてある', () => {
        const text = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
        expect(text).toContain('金平糖どうしを入れ替えると');
        expect(text).toContain('盤にいちばん多い種類が消えます');
    });
});
