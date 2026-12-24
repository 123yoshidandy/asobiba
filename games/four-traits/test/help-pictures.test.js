import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';

const count = (html, text) => html.split(text).length - 1;

describe('遊び方の図', () => {
    it('どの場面も説明の行を持つ', () => {
        ['traits', 'turn', 'win', 'square', 'draw'].forEach(name => expect(pic(name), name).toContain('pic-cap'));
    });

    it('勝ちの図は、判定した4マスを光らせる', () => {
        expect(count(pic('win'), 'm-win')).toBe(8);
        expect(count(pic('square'), 'm-win')).toBe(4);
    });
});
