import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { MILLS } from '../public/js/rules.js';

const SCENES = ['board', 'place', 'move', 'fly', 'mill', 'take', 'blocked'];
const count = (html, text) => html.split(text).length - 1;

describe('遊び方の図', () => {
    it('どの場面も、盤の線と、説明の行を持つ', () => {
        SCENES.forEach(name => {
            const html = pic(name);
            expect(html, name).toContain('class="pic"');
            expect(html, name).toContain('board-lines');
            expect(html, name).toContain('pic-cap');
        });
    });

    it('ミルの図は、ミルの線（金）を2本引き、ミルの数をルールから出す', () => {
        const html = pic('mill');
        expect(count(html, 'class="mill-line')).toBe(2);
        expect(html).toContain(`${MILLS.length}通り`);
    });

    it('取る駒の図は、取れる駒（✕）2つと、ミルの中の駒（盾）3つを示す', () => {
        const html = pic('take');
        expect(count(html, 'class="pic-x"')).toBe(2);
        expect(count(html, 'href="#s-shield"')).toBe(3);
    });

    it('動けない負けの図は、黒がほんとうに動けない局面（動けない旨の説明が出る）', () => {
        expect(pic('blocked')).toContain('動かせない');
    });
});
