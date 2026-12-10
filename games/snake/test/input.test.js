import { describe, it, expect } from 'vitest';
import { SWIPE_DISTANCE, createSwipe, directionOf } from '../public/js/gesture.js';

describe('スワイプ', () => {
    it('動きの大きい軸の向きに曲がる', () => {
        expect(directionOf(30, 5)).toBe('right');
        expect(directionOf(-30, 5)).toBe('left');
        expect(directionOf(4, -40)).toBe('up');
        expect(directionOf(4, 40)).toBe('down');
    });

    it('しきい値より短い動きでは、何も出さない', () => {
        const s = createSwipe();
        s.down(100, 100);
        expect(s.move(100 + SWIPE_DISTANCE - 1, 100)).toEqual([]);
        expect(s.move(100, 100 - SWIPE_DISTANCE + 1)).toEqual([]);
    });

    it('しきい値を超えると、その向きに曲がる操作が 1 つ出る', () => {
        const s = createSwipe();
        s.down(100, 100);
        expect(s.move(100, 100 - SWIPE_DISTANCE)).toEqual([{ type: 'turn', dir: 'up' }]);
    });

    it('指を離さずに続けてなぞると、続けて曲がれる（そのつど起点を替える）', () => {
        const s = createSwipe({ threshold: 20 });
        s.down(100, 100);
        const out = [
            ...s.move(125, 102),   // 右
            ...s.move(126, 130),   // 下
            ...s.move(100, 131)    // 左
        ];
        expect(out.map(c => c.dir)).toEqual(['right', 'down', 'left']);
    });

    it('おなじ向きにまっすぐなぞり続けると、しきい値ごとに操作が出る', () => {
        const s = createSwipe({ threshold: 20 });
        s.down(0, 0);
        const out = [...s.move(21, 0), ...s.move(30, 0), ...s.move(42, 0)];
        expect(out.map(c => c.dir)).toEqual(['right', 'right']);
    });

    it('タップ（動かさずに離す）は何もしない。離したあとの動きも無視する', () => {
        const s = createSwipe();
        s.down(10, 10);
        expect(s.up(10, 10)).toEqual([]);
        expect(s.active).toBe(false);
        expect(s.move(200, 10)).toEqual([]);
    });

    it('cancel で、なぞりを終える', () => {
        const s = createSwipe();
        s.down(10, 10);
        expect(s.active).toBe(true);
        expect(s.cancel()).toEqual([]);
        expect(s.active).toBe(false);
    });

    it('setThreshold で、しきい値を変えられる（下限あり）', () => {
        const s = createSwipe();
        s.setThreshold(40);
        s.down(0, 0);
        expect(s.move(39, 0)).toEqual([]);
        expect(s.move(40, 0)).toHaveLength(1);
        s.setThreshold(1);
        s.down(0, 0);
        expect(s.move(5, 0)).toEqual([]);   // 下限は 8
        expect(s.move(8, 0)).toHaveLength(1);
    });
});
