import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';

// 読みの速さを変えても、点・読んだ深さ・読んだ局面の数が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = [[5, 4], [7, 6], [8, 7]].flatMap(([cols, rows]) => [false, true].map(misere => {
            const board = new Array(cols * rows).fill(0);
            [[0, 1], [1, 2], [2, 1], [3, 2]].forEach(([col, color]) => { board[(rows - 1) * cols + col] = color; });
            return analyze(board, 1, { depth: 5, maxDepth: 8, nodeLimit: 20000, exact: 10, margin: Infinity, misere });
        }));
        expect(results.map(hash)).toEqual([3582685009, 2470299768, 4071807987, 189042937, 431318779, 1174094892]);
    });
});
