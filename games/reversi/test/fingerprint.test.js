import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';

// 読みの速さを変えても、点・読んだ深さ・読んだ局面の数が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = [6, 8, 10].flatMap(n => [false, true].map(misere => {
            const board = new Array(n * n).fill(0);
            const m = n / 2;
            board[(m - 1) * n + m - 1] = 2;
            board[m * n + m] = 2;
            board[(m - 1) * n + m] = 1;
            board[m * n + m - 1] = 1;
            return analyze(board, 1, { depth: 4, maxDepth: 5, nodeLimit: 3000, exact: 0, misere });
        }));
        expect(results.map(hash)).toEqual([1879056360, 444810691, 1125163624, 1394962283, 147680620, 1264138001]);
    });
});
