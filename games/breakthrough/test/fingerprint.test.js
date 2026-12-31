import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';
import { startBoard } from '../public/js/rules.js';

// 読みの速さを変えても、点・読んだ深さ・読んだ局面の数が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = [6, 8].flatMap(n => [false, true].map(knight => analyze(startBoard(n), n, 1, { depth: 3, exact: false, knight })));
        expect(results.map(hash)).toEqual([2294396750, 609563542, 3551316169, 3753794010]);
    });
});
