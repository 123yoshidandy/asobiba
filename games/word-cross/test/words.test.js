import { describe, it, expect } from 'vitest';
import { WORDS } from '../public/js/words.js';
import { KANA } from '../public/js/kana.js';

const hiragana = (text) => text.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

describe('言葉とカギ', () => {
    it('300 語以上で、重なりがない', () => {
        expect(WORDS.length).toBeGreaterThanOrEqual(300);
        expect(new Set(WORDS.map((w) => w.word)).size).toBe(WORDS.length);
    });

    it('言葉は 3〜7 文字で、五十音の盤で打てる', () => {
        const bad = WORDS.filter(({ word }) => word.length < 3 || word.length > 7 || [...word].some((c) => !KANA.has(c)));
        expect(bad).toEqual([]);
    });

    it('カギは 25 文字以内で、答えの言葉が入っていない', () => {
        const bad = WORDS.filter(({ word, clue }) => !clue || [...clue].length > 25 || hiragana(clue).includes(word));
        expect(bad).toEqual([]);
    });
});
