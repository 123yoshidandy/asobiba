import { describe, expect, it } from 'vitest';
import { JUKUGO, KANJI_KEYS } from '../public/js/jukugo.js';
import { boardWidth, checkGuess, maxRows, variantsFor } from '../public/js/logic.js';

describe('熟語', () => {
    it('キーは50字で重なりがなく、熟語はキーの字だけの2字で重なりがない', () => {
        expect(new Set(KANJI_KEYS).size).toBe(50);
        expect(new Set(JUKUGO).size).toBe(JUKUGO.length);
        expect(JUKUGO.every(word => [...word].length === 2 && [...word].every(ch => KANJI_KEYS.includes(ch)))).toBe(true);
    });

    it('2字で、回数は14回。遊び方は2つ', () => {
        expect(boardWidth('jukugo')).toBe(2);
        expect(maxRows('standard', 'jukugo')).toBe(14);
        expect(maxRows('standard', 'word')).not.toBe(14);
        expect(variantsFor('jukugo')).toEqual(['standard', 'hardcore']);
        expect(checkGuess('jukugo', '学校', 2)).toBeNull();
        expect(checkGuess('jukugo', 'ab', 2)).not.toBeNull();
    });
});
