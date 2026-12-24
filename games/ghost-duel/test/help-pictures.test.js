import { describe, it, expect } from 'vitest';
import { pic } from '../public/js/help-pictures.js';

describe('遊び方の図', () => {
    it('どの場面も説明の行を持つ', () => {
        ['types', 'setup', 'move', 'take', 'exit'].forEach(name => expect(pic(name), name).toContain('pic-cap'));
    });

    it('動かす図は、縦横の4マスを光らせる', () => {
        expect(pic('move').split('m-target').length - 1).toBe(4);
    });
});
