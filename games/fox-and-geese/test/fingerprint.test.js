import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';
import { startBoard } from '../public/js/rules.js';

// 読みの速さを変えても、結果が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = ['std', 'diag'].flatMap(variant => [1, 2].flatMap(side => [true, false].map(exact => analyze(startBoard(17), variant, side, { depth: 5, exact, nodeLimit: 20000 }))));
        expect(results.map(hash)).toEqual([1316801775, 353050982, 1150187811, 2296763693, 3951510927, 870389261, 569601758, 1385463351]);
    });
});
