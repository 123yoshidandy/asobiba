import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { PIECES } from '../public/js/rules.js';

const SCENES = ['board', 'place', 'step', 'jump', 'bonus', 'hand', 'blocked'];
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

    it('跳ぶ図は、跳び越される駒（赤い輪）と、跳んで着く先を示す', () => {
        const jump = pic('jump');
        expect(count(jump, 'm-over')).toBe(1);
        expect(count(jump, 'm-capture')).toBe(1);
        expect(pic('hand')).toContain('m-over');
    });

    it('ボーナスの図は、盤の上の相手の駒すべてに✕を付ける', () => {
        expect(count(pic('bonus'), 'class="pic-x"')).toBe(3);
    });

    it('動けない負けの図は、黒がほんとうに動けない局面（動けない旨の説明が出る）', () => {
        expect(pic('blocked')).toContain('動かせない');
    });

    it('歩く図は、歩ける先（光るマス）だけを示し、跳べる先は示さない', () => {
        const step = pic('step');
        expect(count(step, 'm-target')).toBeGreaterThanOrEqual(2);
        expect(step).not.toContain('m-capture');
    });

    it('盤の図は、駒の数をルールから出す', () => {
        expect(pic('board')).toContain(`${PIECES}個`);
    });
});
