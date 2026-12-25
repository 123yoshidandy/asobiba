import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { PIECES } from '../public/js/rules.js';

const SCENES = ['board', 'place', 'win', 'step', 'link', 'blocked', 'draw', 'three'];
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

    it('盤は、縦3・横3の線と、斜め2本と、9つの点を持つ', () => {
        const html = pic('board');
        expect(count(html, 'class="grid-line"')).toBe(6);
        expect(count(html, 'class="diag-line"')).toBe(2);
        expect(count(html, 'class="hole"')).toBe(9);
        expect(html).toContain(`${PIECES}個`);
    });

    it('置く図は、置く点（光る点）と、置いた駒（金の枠）を出す', () => {
        const html = pic('place');
        expect(count(html, 'm-target')).toBe(1);
        expect(count(html, 'm-put')).toBe(1);
    });

    it('勝ちの図は、2つの場面で3つ並んだ駒と勝ちの線を出す（並びはルールから計算）', () => {
        const html = pic('win');
        expect(count(html, 'm-win')).toBe(6);
        expect(count(html, 'class="win-line"')).toBe(2);
    });

    it('動かす図は、行き先（光る点）と、動かせる駒を出す', () => {
        const html = pic('step');
        expect(count(html, 'm-target')).toBe(1);
        expect(count(html, 'm-from')).toBe(1);
        expect(count(html, 'm-put')).toBe(1);
    });

    it('つながりの図は、隅は3点、辺の真ん中は3点へ動けることを光る点で示す', () => {
        const html = pic('link');
        expect(count(html, 'm-target')).toBe(6);
    });

    it('負けの図は、黒が動かせないことをルールから確かめている', () => {
        expect(pic('blocked')).toContain('白の勝ち');
    });

    it('引き分けの図は、3回を示す', () => {
        expect(pic('draw')).toContain('3回');
    });
});
