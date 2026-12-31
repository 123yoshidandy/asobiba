import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';
import { startBoard } from '../public/js/rules.js';

// 読みの速さを変えても、結果が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = ['five', 'all'].flatMap(rule => [true, false].map(exact => analyze(startBoard(), 1, rule, null, { depth: 4, exact, nodeLimit: 20000 })));
        expect(results.map(hash)).toEqual([2056442082, 3029664945, 2056442082, 3029664945]);
    });
});
