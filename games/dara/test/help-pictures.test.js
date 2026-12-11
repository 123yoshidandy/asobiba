import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { PIECES } from '../public/js/rules.js';

const SCENES = ['board', 'place', 'four', 'move', 'capture', 'exact', 'take', 'blocked'];
const count = (html, text) => html.split(text).length - 1;

describe('遊び方の図', () => {
    it('どの場面も、盤のマスと、説明の行を持つ', () => {
        SCENES.forEach(name => {
            const html = pic(name);
            expect(html, name).toContain('class="pic"');
            expect(html, name).toContain('board-lines');
            expect(html, name).toContain('pic-cap');
        });
    });

    it('取る図は、動かした先でちょうど3つの並び（金の線）ができる。4つ以上の図は、線が出ない', () => {
        expect(count(pic('capture'), 'class="trio-line')).toBe(1);
        expect(pic('capture')).toContain('m-capture');
        const exact = pic('exact');
        expect(count(exact, 'class="trio-line')).toBe(0);
        expect(exact).toContain('4つ');
    });

    it('置けないマスの図は、4つ以上になるマスを2つ示す', () => {
        expect(count(pic('four'), 'm-ng')).toBe(2);
    });

    it('取る駒の図は、相手の駒すべてに✕を付ける', () => {
        expect(count(pic('take'), 'class="pic-x"')).toBe(4);
    });

    it('動けない負けの図は、黒がほんとうに動けない局面（動けない旨の説明が出る）', () => {
        expect(pic('blocked')).toContain('動かせない');
    });

    it('盤の図は、駒の数をルールから出す', () => {
        expect(pic('board')).toContain(`${PIECES}個`);
    });
});
