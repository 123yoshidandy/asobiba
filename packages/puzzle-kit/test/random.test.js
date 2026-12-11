import { describe, expect, it } from 'vitest';
import { createRandom, hashSeed, randomInt, shuffle } from '../client/js/random.js';

// 今日のパズル（hashSeed('daily:…')）・組の問題・保存した途中経過は、この値に依存する。変えると別の問題になる
describe('puzzle-kit の乱数', () => {
    it('createRandom の値は mulberry32 のまま変わらない', () => {
        const random = createRandom(1);
        expect([random(), random(), random()]).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
    });

    it('hashSeed の値は FNV-1a のまま変わらない', () => {
        expect(hashSeed('')).toBe(0x811c9dc5);
        expect(hashSeed('a')).toBe(0xe40c292c);
        expect(hashSeed('foobar')).toBe(0xbf9cf968);
    });

    it('同じシードからは同じ順の shuffle・randomInt になる', () => {
        expect(shuffle([1, 2, 3, 4, 5], createRandom(7))).toEqual(shuffle([1, 2, 3, 4, 5], createRandom(7)));
        const random = createRandom(3);
        for (let i = 0; i < 200; i++) {
            const n = randomInt(random, 6);
            expect(Number.isInteger(n) && n >= 0 && n < 6).toBe(true);
        }
    });
});
