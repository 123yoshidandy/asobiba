import { describe, it, expect } from 'vitest';
import { pic, moveSample, cutSample } from '../public/js/help-pictures.js';
import { helpHtml } from '../public/js/board-view.js';

describe('遊び方の図', () => {
    it('どの場面も遊び方に入っていて、読み上げの文を持つ', () => {
        const help = helpHtml();
        ['move','cut'].forEach(name => {
            expect(help).toContain(pic(name));
            expect(pic(name)).toMatch(/role="img" aria-label="[^"]+"/);
            expect(pic(name)).not.toMatch(/undefined|NaN/);
        });
    });

    it('動かす図は高さ2の塔、切る図は塔が消える', () => {
        const move = moveSample();
        expect(move.state.h[move.command.from]).toBe(2);
        const cut = cutSample();
        expect(cut.gone.length).toBeGreaterThan(0);
        expect(cut.gone.every(pt => cut.after.h[pt] === 0)).toBe(true);
    });
});
