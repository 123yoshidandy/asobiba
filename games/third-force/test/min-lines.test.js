import { describe, it, expect, beforeEach } from 'vitest';
import { MIN_KEY, activeLines, loadMinLines, recordMinLines } from '../public/js/min-lines.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { encodeTactic } from '../public/js/codec.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};
beforeEach(() => data.clear());

const sample = BUILTIN.sample;
const lines = (n, name = 'ためし') => ({ ...sample, name, rules: sample.rules.slice(0, n) });

describe('最少の行数の記録', () => {
    it('切ってある行は数えない', () => {
        expect(activeLines({ rules: [{ on: true }, { on: false }, { on: true }] })).toBe(2);
    });

    it('少なくなったときだけ残す。同じ行数なら前のもの', () => {
        expect(recordMinLines('wave', lines(4, '前'))).toEqual({ n: 4, before: null });
        expect(recordMinLines('wave', lines(4, '後'))).toBe(null);
        expect(recordMinLines('wave', lines(5))).toBe(null);
        expect(loadMinLines().wave.tactic.name).toBe('前');
        expect(recordMinLines('wave', lines(2))).toEqual({ n: 2, before: 4 });
        expect(loadMinLines().wave.n).toBe(2);
    });

    it('壊れた値・いない id・行数の合わない記録は捨てる', () => {
        for (const broken of ['{', '1', '{"best":5}', '{"best":{"wave":null}}', '{"best":{"wave":{"n":1,"code":"!!"}}}']) {
            data.set(MIN_KEY, broken);
            expect(loadMinLines()).toEqual({});
        }
        data.set(MIN_KEY, JSON.stringify({ best: { nobody: { n: 4, code: encodeTactic(lines(4)) }, wave: { n: 1, code: encodeTactic(lines(4)) }, edge: { n: 4, code: encodeTactic(lines(4)) } } }));
        expect(Object.keys(loadMinLines())).toEqual(['edge']);
    });
});
