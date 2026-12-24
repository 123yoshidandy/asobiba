import { describe, it, expect } from 'vitest';
import { pic, turnSample } from '../public/js/help-pictures.js';
import { helpHtml } from '../public/js/board-view.js';

describe('遊び方の図', () => {
    it('どの場面も遊び方に入っていて、読み上げの文を持つ', () => {
        const help = helpHtml();
        ['turn'].forEach(name => {
            expect(help).toContain(pic(name));
            expect(pic(name)).toMatch(/role="img" aria-label="[^"]+"/);
            expect(pic(name)).not.toMatch(/undefined|NaN/);
        });
    });

    it('図の手は、動いてから落とす正しい手', () => {
        const { start, to, pt, after } = turnSample();
        expect(after.pawns[0]).toBe(to);
        expect(after.cells[pt]).toBe(0);
        expect(start.cells[pt]).toBe(1);
    });
});
