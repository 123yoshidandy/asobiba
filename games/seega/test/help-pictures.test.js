import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';
import { PIECES } from '../public/js/rules.js';
import { MAX_MOVE_TURNS } from '../public/js/game.js';

const SCENES = ['board', 'place', 'move', 'stuck', 'capture', 'double', 'chain', 'safe', 'win', 'draw'];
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

    it('取る図は、取られる駒（赤い輪）をルールの判定から出す。取らない図には出ない', () => {
        expect(count(pic('capture'), 'm-cap')).toBe(1);
        expect(count(pic('double'), 'm-cap')).toBe(2);
        expect(count(pic('chain'), 'm-cap')).toBe(2);
        expect(count(pic('win'), 'm-cap')).toBe(1);
        expect(count(pic('stuck'), 'm-cap')).toBe(2);
        expect(count(pic('safe'), 'm-cap')).toBe(0);
        expect(count(pic('move'), 'm-cap')).toBe(0);
    });

    it('動かす図は、縦か横の隣の行き先を光らせる', () => {
        expect(count(pic('move'), 'm-target')).toBe(4);
    });

    it('引き分けの図は、3回と手数の上限を示す', () => {
        expect(pic('draw')).toContain('3回');
        expect(pic('draw')).toContain(`${MAX_MOVE_TURNS}番`);
    });

    it('盤の図は、駒の数をルールから出す', () => {
        expect(pic('board')).toContain(`${PIECES}個`);
        // 全部置いた盤：中央だけが空き、駒は24個
        expect(count(pic('board'), 'class="mp')).toBe(25);
    });
});
