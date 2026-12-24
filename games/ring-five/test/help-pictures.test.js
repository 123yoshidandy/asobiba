import { describe, it, expect } from 'vitest';
import { pic, flipSample } from '../public/js/help-pictures.js';
import { helpHtml } from '../public/js/board-view.js';

describe('遊び方の図', () => {
    it('どの場面も遊び方に入っていて、読み上げの文を持つ', () => {
        const help = helpHtml();
        ['flip'].forEach(name => {
            expect(help).toContain(pic(name));
            expect(pic(name)).toMatch(/role="img" aria-label="[^"]+"/);
            expect(pic(name)).not.toMatch(/undefined|NaN/);
        });
    });

    it('図の手は置ける手で、飛び越えた印が裏返る', () => {
        const { legal, jumped, from, after } = flipSample();
        expect(legal).toBe(true);
        expect(jumped.map(pt => after.pts[pt])).toEqual([3, 3]);
        expect(after.pts[from]).toBe(3);
    });
});
