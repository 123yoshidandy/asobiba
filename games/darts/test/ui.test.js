// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { outsidePad, soloTitle } from '../public/js/ui.js';

describe('投げるのをやめる', () => {
    const rect = { left: 10, right: 360, top: 400, bottom: 600 };
    it('狙う場所から少し出ただけなら投げる。余裕より外なら取りやめ', () => {
        expect(outsidePad(100, 500, rect)).toBe(false);
        expect(outsidePad(100, 360, rect)).toBe(false);
        expect(outsidePad(100, 300, rect)).toBe(true);
        expect(outsidePad(420, 500, rect)).toBe(true);
    });
});

describe('1人で遊んだときの題', () => {
    it('カウントアップは点、01 とクリケットは上がったかどうかと投数', () => {
        expect(soloTitle('countup', { score: 321, thrown: 24 }, true)).toBe('321点');
        expect(soloTitle('01', { score: 0, thrown: 27 }, true)).toBe('上がり（27投）');
        expect(soloTitle('cricket', { score: 40, thrown: 75 }, false)).toBe('上がれませんでした（75投）');
        expect(soloTitle('01', { score: 40, thrown: 150 }, false, true)).toBe('上がれませんでした');
    });
});
