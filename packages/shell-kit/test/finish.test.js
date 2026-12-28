import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// loop.js はゲームの側のファイルを読み込むので、終わりの音の式だけを取り出して確かめる
const source = fs.readFileSync(new URL('../src/loop.js', import.meta.url), 'utf8');
const expression = source.match(/const \{ won, draw \} = this\.rules\.outcomeOf\(state\);\s*music\.play\((.+)\);/)[1];
const soundOf = new Function('won', 'draw', `return ${expression};`);

describe('終わりの音', () => {
    it('勝ちは win、引き分けは notify、ほかは lose', () => {
        expect(soundOf(true, false)).toBe('win');
        expect(soundOf(false, true)).toBe('notify');
        expect(soundOf(false, false)).toBe('lose');
    });

    it('draw を返さないゲームは、勝ちと負けだけになる', () => {
        expect(soundOf(true, undefined)).toBe('win');
        expect(soundOf(false, undefined)).toBe('lose');
    });
});
