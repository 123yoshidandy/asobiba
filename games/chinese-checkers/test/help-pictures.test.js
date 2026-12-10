import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { symbolsSvg } from '../public/js/art.js';

describe('遊び方の図', () => {
    it('どの場面も、駒と穴の入った SVG を返す。連続ジャンプの図には、1・2・3の番号が入る', () => {
        for (const name of ['goal', 'step', 'jump', 'chain', 'camps', 'win']) {
            const html = pic(name);
            expect(html, name).toContain('<svg');
            expect(html, name).toContain('class="hole');
            expect(html, name).toContain('pic-cap');
        }
        const chain = pic('chain');
        ['1', '2', '3'].forEach(n => expect(chain).toContain(`>${n}</text>`));
        expect(pic('camps').match(/<svg class="starboard/g)).toHaveLength(4);
        expect(pic('win')).toContain('win-ring');
        expect(symbolsSvg()).toContain('id="d-5"');
    });
});
