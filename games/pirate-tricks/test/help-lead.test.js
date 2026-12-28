import fs from 'node:fs';
import { describe, it, expect } from 'vitest';

describe('遊び方の色の指定', () => {
    it('人物の札が先に出たときは、色の指定がないと書いてある', () => {
        const text = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
        expect(text).toContain('が先に出たときは、その回に色の指定はありません');
    });
});
