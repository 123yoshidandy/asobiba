// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { toastTop } from '../public/js/ui.js';

const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height });
const box = rect(20, 420, 335, 60);

describe('知らせの場所', () => {
    it('光らせた所に重ならなければ、動かさない', () => {
        expect(toastTop(box, [rect(100, 200, 44, 60)])).toBe(null);
        expect(toastTop(rect(150, 420, 100, 60), [rect(10, 430, 44, 60)])).toBe(null); // 横に離れている
    });

    it('重なるときは、光らせた所のすぐ上へ移す', () => {
        expect(toastTop(box, [rect(100, 430, 44, 60)])).toBe(430 - 8 - 60);
    });

    it('移した先がもう1つに重なるなら、その上まで移す', () => {
        expect(toastTop(box, [rect(100, 430, 44, 60), rect(200, 340, 44, 60)])).toBe(340 - 8 - 60);
    });

    it('空いた場所がなければ、動かさない', () => {
        expect(toastTop(box, [rect(100, 430, 44, 60), rect(0, 10, 375, 400)])).toBe(null);
    });
});
