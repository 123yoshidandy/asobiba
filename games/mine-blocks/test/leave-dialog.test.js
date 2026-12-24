import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), 'utf8');

describe('対戦を抜ける確認', () => {
    it('ブラウザの確認の窓は使わず、ゲームの窓で聞く', () => {
        const code = read('js/top.js');
        expect(code).not.toContain('confirm(');
        const html = read('index.html');
        for (const id of ['leaveDialog', 'leaveYes', 'leaveNo']) expect(html).toContain(`id="${id}"`);
    });
});
