import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, sceneHtml } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('場面は 4〜8 つで、遊び方の [data-pic] と1つずつ対応する', () => {
        expect(SCENE_NAMES.length).toBeGreaterThanOrEqual(4);
        expect(SCENE_NAMES.length).toBeLessThanOrEqual(8);
        const used = [...html.matchAll(/data-pic="(\w+)"/g)].map(match => match[1]);
        expect([...used].sort()).toEqual([...SCENE_NAMES].sort());
    });

    it.each(SCENE_NAMES)('%s：画面と同じタイルで描き、未定義の値が混ざらない', (name) => {
        const out = sceneHtml(name);
        expect(out).toContain('class="tile');
        expect(out).toContain('class="cell');
        expect(out).not.toMatch(/undefined|NaN/);
    });

    it('合体の図は、ルールで計算した値になっている（2 + 2 = 4。2・2・2・2 は 4・4）', () => {
        expect(sceneHtml('merge')).toContain('data-value="4"');
        const once = sceneHtml('once');
        expect([...once.matchAll(/data-value="4"/g)].length).toBeGreaterThanOrEqual(4);
    });

    it('難しさの図は、game.js の盤の大きさと目標から作る', () => {
        const out = sceneHtml('levels');
        expect(out).toContain('目標 2048');
        expect(out).toContain('目標 256');
        expect(out).toContain('--n:5');
        expect(out).toContain('--n:3');
    });
});
