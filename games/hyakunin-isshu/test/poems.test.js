import { describe, it, expect } from 'vitest';
import { POEMS } from '../public/js/poems.js';
import { decidedLength, kimariji } from '../public/js/kimariji.js';
import { columnsOf } from '../public/js/card-view.js';

describe('百首の本文', () => {
    it('100首そろい、句は上が3つ・下が2つで、読みは平仮名だけ', () => {
        expect(POEMS).toHaveLength(100);
        for (const poem of POEMS) {
            expect(poem.upper.split(' ')).toHaveLength(3);
            expect(poem.lower.split(' ')).toHaveLength(2);
            expect((poem.upper + poem.lower).replace(/ /g, '')).toMatch(/^[ぁ-んゐゑ]+$/);
            expect(poem.author && poem.authorKana && poem.upperText && poem.lowerText).toBeTruthy();
        }
        expect(new Set(POEMS.map((p) => p.lower)).size).toBe(100);
    });

    it('決まり字の字数の分布が、知られている数と合う', () => {
        const count = {};
        for (const poem of POEMS) count[decidedLength(poem.no)] = (count[decidedLength(poem.no)] ?? 0) + 1;
        expect(count).toEqual({ 1: 7, 2: 42, 3: 37, 4: 6, 5: 2, 6: 6 });
        expect([87, 18, 57, 22, 70, 81, 77].map((no) => kimariji(no)).sort()).toEqual(['さ', 'す', 'せ', 'ふ', 'ほ', 'む', 'め']);
    });

    it('取り札は3行に分けても字が欠けない', () => {
        for (const poem of POEMS) expect(columnsOf(poem.lower).join('')).toBe(poem.lower.replace(/ /g, ''));
    });
});
