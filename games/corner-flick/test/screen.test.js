// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';

const screen = (seat, isOnline = false) => Object.assign(Object.create(UI.prototype), { view: { seat }, controller: { isOnline } });

describe('打ち駒の位置のつまみ', () => {
    it('2人で1台の上側の人は、画面の左右に合わせて逆にする', () => {
        expect(screen(0).sliderSign).toBe(1);
        expect(screen(1).sliderSign).toBe(-1);
    });

    it('オンラインの上側の人は、盤を回すので逆にしない', () => {
        expect(screen(1, true).sliderSign).toBe(1);
    });
});
