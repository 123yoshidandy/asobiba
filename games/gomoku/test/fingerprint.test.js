import { describe, it, expect } from 'vitest';
import { chooseMove } from '../public/js/ai.js';

// 読みの速さを変えても、点・読んだ深さ・読んだ局面の数が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = ['plain', 'torus'].flatMap(field => [{}, { renju: true }, { caro: true }].map(extra => {
            const board = new Array(15 * 15).fill(0);
            [[7, 7, 1], [7, 8, 2], [9, 9, 1], [6, 6, 2]].forEach(([y, x, color]) => { board[y * 15 + x] = color; });
            return chooseMove(board, 15, 1, { level: 'strong', field, maxMs: 1e9, now: () => 0, ...extra });
        }));
        expect(results.map(hash)).toEqual([641898041, 3752899357, 641898041, 1041410926, 3393192624, 1041410926]);
    });
});
