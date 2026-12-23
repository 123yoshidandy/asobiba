import { describe, expect, it } from 'vitest';
import { createRandom, createSeed, hashSeed, nextRandom, randomInt, shuffle } from '../src/random.js';

describe('createRandom', () => {
    it('同じシードからは同じ順で同じ値が出る', () => {
        const a = createRandom(42);
        const b = createRandom(42);
        const seqA = Array.from({ length: 20 }, () => a());
        const seqB = Array.from({ length: 20 }, () => b());
        expect(seqA).toEqual(seqB);
    });

    it('値は mulberry32 のまま変わらない（変えると、保存した記録や CPU の手が再現できなくなる）', () => {
        const random = createRandom(1);
        expect([random(), random(), random()]).toEqual([0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
    });

    it('値は [0, 1) に収まり、シードは 32 ビットに丸める', () => {
        const random = createRandom(-1);
        for (let i = 0; i < 1000; i++) {
            const value = random();
            expect(value).toBeGreaterThanOrEqual(0);
            expect(value).toBeLessThan(1);
        }
        expect(createRandom(2 ** 32 + 5)()).toBe(createRandom(5)());
    });
});

describe('createSeed', () => {
    it('0 以上 2^32 未満の整数を返す', () => {
        for (let i = 0; i < 100; i++) {
            const seed = createSeed();
            expect(Number.isInteger(seed)).toBe(true);
            expect(seed).toBeGreaterThanOrEqual(0);
            expect(seed).toBeLessThan(2 ** 32);
        }
    });
});

describe('shuffle', () => {
    it('その場で並べ替えて同じ配列を返し、要素は変わらない', () => {
        const array = [1, 2, 3, 4, 5, 6, 7, 8];
        const result = shuffle(array, createRandom(7));
        expect(result).toBe(array);
        expect([...array].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it('同じシードなら同じ並びになる', () => {
        expect(shuffle([1, 2, 3, 4, 5, 6, 7, 8], createRandom(3))).toEqual(shuffle([1, 2, 3, 4, 5, 6, 7, 8], createRandom(3)));
    });
});

describe('nextRandom', () => {
    it('状態を数で持つ形でも、createRandom と同じ値の列になる', () => {
        for (const seed of [0, 1, 0xffffffff]) {
            const random = createRandom(seed);
            let state = seed;
            for (let i = 0; i < 100; i++) {
                const next = nextRandom(state);
                expect(next.value).toBe(random());
                state = next.state;
            }
        }
    });

    it('状態は 32 ビットの整数で進む', () => {
        expect(nextRandom(1).state).toBe(0x6D2B79F6);
        expect(nextRandom(0xffffffff).state).toBe(0x6D2B79F4);
    });
});

describe('randomInt', () => {
    it('0 以上 n 未満の整数を返す', () => {
        const random = createRandom(5);
        const values = Array.from({ length: 200 }, () => randomInt(random, 3));
        expect(new Set(values)).toEqual(new Set([0, 1, 2]));
    });
});

describe('hashSeed', () => {
    it('FNV-1a の 32 ビットの値になる（UTF-16 の符号単位ごと）', () => {
        expect(hashSeed('')).toBe(0x811c9dc5);
        expect(hashSeed('a')).toBe(0xe40c292c);
        expect(hashSeed('foobar')).toBe(0xbf9cf968);
        expect(hashSeed('\u{1F3B2}')).toBe(hashSeed('\uD83C\uDFB2'));
    });
});
