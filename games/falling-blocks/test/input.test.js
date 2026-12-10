import { describe, it, expect } from 'vitest';
import { ARR_FRAMES, DAS_FRAMES, createRepeater } from '../public/js/das.js';
import { FLICK_MS, TAP_MS, createSwipe } from '../public/js/gesture.js';

// n フレーム進めて、動いたフレーム番号（0 始まり）の配列を返す
function run(repeater, frames) {
    const moves = [];
    for (let f = 0; f < frames; f++) {
        const dir = repeater.step();
        if (dir) moves.push([f, dir]);
    }
    return moves;
}

describe('長押しの連続移動（DAS）', () => {
    it('押した瞬間に 1 マス動き、DAS フレーム待ってから、ARR フレームごとに動く', () => {
        const r = createRepeater();
        r.press(-1);
        const moves = run(r, DAS_FRAMES + ARR_FRAMES * 3 + 1);
        expect(moves[0]).toEqual([0, -1]);
        expect(moves[1][0]).toBe(DAS_FRAMES);
        expect(moves[2][0]).toBe(DAS_FRAMES + ARR_FRAMES);
        expect(moves[3][0]).toBe(DAS_FRAMES + ARR_FRAMES * 2);
        expect(moves.every(([, dir]) => dir === -1)).toBe(true);
    });

    it('DAS が来る前に離すと、1 マスだけ。離したあとは動かない', () => {
        const r = createRepeater();
        r.press(1);
        expect(run(r, 3)).toEqual([[0, 1]]);
        r.release(1);
        expect(run(r, 40)).toEqual([]);
    });

    it('左右を同時に押すと、あとから押した向き。離すと、残っている向きがすぐ続きから動く', () => {
        const r = createRepeater();
        r.press(-1);
        run(r, 20);
        r.press(1);
        expect(r.step()).toBe(1);
        run(r, 15);
        r.release(1);
        const next = run(r, 3);
        expect(next.length).toBeGreaterThan(0);
        expect(next.every(([, dir]) => dir === -1)).toBe(true);
    });

    it('同じ向きを押し直しても（キーリピート）、やり直しにならない', () => {
        const control = createRepeater();
        control.press(1);
        const expected = run(control, DAS_FRAMES + 4);
        const r = createRepeater();
        r.press(1);
        const moves = run(r, 5);
        r.press(1);
        moves.push(...run(r, DAS_FRAMES - 1).map(([f, d]) => [f + 5, d]));
        expect(moves).toEqual(expected);
    });
});

describe('スワイプの操作', () => {
    it('ほとんど動かさずに離す（タップ）と、右回り', () => {
        const s = createSwipe({ cell: 20 });
        s.down(100, 100, 0);
        expect(s.up(102, 101, 120)).toEqual([{ type: 'rotate', dir: 1 }]);
    });

    it('長く押したままは、タップではない', () => {
        const s = createSwipe({ cell: 20 });
        s.down(100, 100, 0);
        expect(s.up(100, 100, TAP_MS + 50)).toEqual([]);
    });

    it('左右に動かすと、1 マスぶんずつずらす。動かしたあとは回さない', () => {
        const s = createSwipe({ cell: 20 });
        s.down(100, 100, 0);
        expect(s.move(110, 100, 30)).toEqual([]);
        expect(s.move(121, 100, 60)).toEqual([{ type: 'move', dir: 1 }]);
        expect(s.move(59, 100, 90)).toEqual(Array(3).fill({ type: 'move', dir: -1 }));
        expect(s.up(59, 100, 100)).toEqual([]);
    });

    it('下へ動かし続けるとソフトドロップ、離すと止まる', () => {
        const s = createSwipe({ cell: 20 });
        s.down(100, 100, 0);
        expect(s.move(100, 120, 50)).toEqual([]);
        expect(s.move(100, 135, 100)).toEqual([{ type: 'soft', down: true }]);
        expect(s.up(100, 140, 400)).toEqual([{ type: 'soft', down: false }]);
    });

    it('上へ素早くはじく（フリック）と、ハードドロップ。ゆっくりだと何も起きない', () => {
        const fast = createSwipe({ cell: 20 });
        fast.down(100, 200, 0);
        fast.move(101, 140, 80);
        expect(fast.up(101, 120, 120)).toEqual([{ type: 'hard' }]);
        const slow = createSwipe({ cell: 20 });
        slow.down(100, 200, 0);
        expect(slow.up(100, 120, FLICK_MS + 200)).toEqual([]);
    });

    it('取り消されたら、ソフトドロップを止める', () => {
        const s = createSwipe({ cell: 20 });
        s.down(0, 0, 0);
        s.move(0, 60, 10);
        expect(s.cancel()).toEqual([{ type: 'soft', down: false }]);
        expect(s.active).toBe(false);
    });
});
