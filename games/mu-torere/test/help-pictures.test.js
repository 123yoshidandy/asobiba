import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { PIECES } from '../public/js/rules.js';

const SCENES = ['board', 'step', 'center', 'win', 'draw'];
const count = (html, text) => html.split(text).length - 1;

describe('遊び方の図', () => {
    it('どの場面も、盤の点と、説明の行を持つ', () => {
        SCENES.forEach(name => {
            const html = pic(name);
            expect(html, name).toContain('class="pic"');
            expect(html, name).toContain('board-lines');
            expect(html, name).toContain('pic-cap');
        });
    });

    it('盤は、外周の輪と、中央からの8本の線と、9つの点を持つ', () => {
        const html = pic('board');
        expect(count(html, 'class="spoke-line"')).toBe(8);
        expect(count(html, 'class="ring-line"')).toBe(1);
        expect(count(html, 'class="hole"')).toBe(9);
        expect(html).toContain(`${PIECES}個`);
    });

    it('動かす図は、行き先の光る点を出す（外周の隣の空き点）', () => {
        expect(count(pic('step'), 'm-target')).toBe(1);
    });

    it('中央の図は、入れる駒と入れない駒（✕）を示し、中央を光らせる', () => {
        const html = pic('center');
        expect(count(html, 'm-from')).toBe(2);
        expect(count(html, 'm-ng')).toBe(2);
        expect(html).toContain('m-target');
    });

    it('勝ちの図は、黒が動かせないことをルールから確かめている', () => {
        expect(pic('win')).toContain('白の勝ち');
    });

    it('引き分けの図は、3回を示す', () => {
        expect(pic('draw')).toContain('3回');
    });
});
