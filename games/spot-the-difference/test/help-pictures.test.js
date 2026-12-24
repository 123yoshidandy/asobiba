import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { SCENE_NAMES, sceneHtml } from '../public/js/help-pictures.js';

const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');

describe('遊び方の図', () => {
    it('index.html の場面がすべてあり、小さな画面に収まる', () => {
        expect([...html.matchAll(/data-pic="(\w+)"/g)].map(m => m[1])).toEqual(SCENE_NAMES);
        for (const name of SCENE_NAMES) {
            const out = sceneHtml(name);
            expect(out).toContain('aria-hidden="true"');
            expect(out).not.toMatch(/undefined|NaN/);
            for (const [, w, h] of out.matchAll(/width="(\d+)" height="(\d+)" aria-hidden/g)) {
                expect(Number(w)).toBeLessThanOrEqual(300);
                expect(Number(h)).toBeLessThanOrEqual(260);
            }
        }
    });
});
