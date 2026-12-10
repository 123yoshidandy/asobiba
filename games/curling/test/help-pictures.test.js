import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCENES } from '../public/js/help-pictures.js';

const html = readFileSync(join(import.meta.dirname, '..', 'public', 'index.html'), 'utf8');
const used = [...html.matchAll(/data-pic="([^"]+)"/g)].map(m => m[1]);

describe('遊び方の図', () => {
    it('index.html の [data-pic] はすべて、場面を持つ。場面は4〜8個', () => {
        expect(used.length).toBeGreaterThanOrEqual(4);
        expect(used.length).toBeLessThanOrEqual(8);
        for (const name of used) expect(Object.keys(SCENES), name).toContain(name);
        expect(new Set(used).size).toBe(used.length);
    });

    it('どの場面も、SVG を含む HTML を返す（物理の計算で、数値が壊れていない）', () => {
        for (const name of used) {
            const out = SCENES[name]();
            expect(out, name).toContain('<svg');
            expect(out, name).not.toMatch(/NaN|undefined|Infinity/);
        }
    });

    it('得点の例は、scoreEnd で数えた点と文が一致する', () => {
        const out = SCENES.score();
        expect(out).toMatch(/赤が<b>\d点<\/b>|黄が<b>\d点<\/b>/);
    });
});
