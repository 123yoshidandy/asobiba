import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';

// main.js は読み込むと画面を組み立てるので、書き方を確かめる
describe('オンラインで操作が断られたとき', () => {
    it('理由を画面に出す', () => {
        const source = readFileSync(join(import.meta.dirname, '../public/js/main.js'), 'utf8');
        expect(source).toMatch(/onError: \(message\) => \{\s*music\.play\('error'\);\s*toast\(message\);/);
    });
});
