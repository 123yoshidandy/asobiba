import { describe, it, expect } from 'vitest';
import { analyze } from '../public/js/engine.js';
import { initialBoard, VARIANTS } from '../public/js/rules.js';

// 読みの速さを変えても、点・読んだ深さ・読んだ局面の数が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = VARIANTS.flatMap(variant => [[6, 4], [8, 7]].map(([pits, seeds]) => analyze(initialBoard(pits, seeds), 0, { depth: 4, maxDepth: 8, nodeLimit: 3000, variant })));
        expect(results.map(hash)).toEqual([400235565, 601196984, 717127434, 4106627727, 2020494686, 2976191675]);
    });
});
