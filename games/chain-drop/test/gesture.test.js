import { describe, it, expect } from 'vitest';
import { createSwipe } from '../public/js/gesture.js';

describe('指の操作', () => {
    it('タップは右回り', () => {
        const s = createSwipe({ cell: 30 });
        s.down(10, 10, 0);
        expect(s.up(11, 11, 100)).toEqual([{ type: 'rotate', dir: 1 }]);
    });

    it('左右になぞると、1 マス分ごとに動く', () => {
        const s = createSwipe({ cell: 30 });
        s.down(100, 100, 0);
        expect(s.move(165, 102, 200)).toEqual([{ type: 'move', dir: 1 }, { type: 'move', dir: 1 }]);
        expect(s.up(165, 102, 300)).toEqual([]);
    });

    it('下へゆっくりなぞると速く落とし、離すと戻す', () => {
        const s = createSwipe({ cell: 30 });
        s.down(100, 100, 0);
        expect(s.move(100, 150, 300)).toEqual([{ type: 'soft', down: true }]);
        expect(s.up(100, 160, 900)).toEqual([{ type: 'soft', down: false }]);
    });

    it('下へ素早くはじくと、一気に落とす', () => {
        const s = createSwipe({ cell: 30 });
        s.down(100, 100, 0);
        s.move(100, 140, 40);
        expect(s.up(100, 180, 90)).toEqual([{ type: 'hard' }]);
    });
});
