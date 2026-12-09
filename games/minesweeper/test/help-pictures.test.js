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

    it.each(SCENE_NAMES)('%s：画面と同じマスで描き、未定義の値が混ざらない', (name) => {
        const out = sceneHtml(name);
        expect(out).toContain('class="cell');
        expect(out).not.toMatch(/undefined|NaN/);
    });

    it('数字の図は、ルールで数えた値になっている（まわりの地雷が3つの 3）', () => {
        expect(sceneHtml('number')).toContain('aria-label="数字の 3"');
    });
});
