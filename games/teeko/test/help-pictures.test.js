import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { PIECES } from '../public/js/rules.js';

const SCENES = ['board', 'place', 'move', 'line', 'diagonal', 'square', 'notwin', 'draw'];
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

    it('一直線・ななめ・正方形の図は、勝ちの並び（金の線か枠）が1つ出る。勝てない図は出ない', () => {
        ['line', 'diagonal', 'square'].forEach(name => expect(count(pic(name), 'class="win-'), name).toBe(1));
        expect(pic('line')).toContain('win-line');
        expect(pic('square')).toContain('win-square');
        expect(count(pic('notwin'), 'class="win-')).toBe(0);
    });

    it('動かす図は、隣の8方向の行き先を光らせる', () => {
        expect(count(pic('move'), 'm-target')).toBe(8);
    });

    it('引き分けの図は、3回と手数の上限を示す', () => {
        expect(pic('draw')).toContain('3回');
        expect(pic('draw')).toContain('120番');
    });

    it('盤の図は、駒の数をルールから出す', () => {
        expect(pic('board')).toContain(`${PIECES}個`);
    });
});
