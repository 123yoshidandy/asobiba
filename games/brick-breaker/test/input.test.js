import { describe, it, expect } from 'vitest';
import { createKeyDirection, directionOfKey } from '../public/js/keys.js';
import { TAP_DISTANCE, TAP_MS, createTap, toFieldX } from '../public/js/gesture.js';

describe('キーでパドルを動かす向き', () => {
    it('押している間その向き。両方押したときは、あとから押した向き。離すと残りの向きに戻る', () => {
        const keys = createKeyDirection();
        expect(keys.dir).toBe(0);
        keys.press(-1);
        expect(keys.dir).toBe(-1);
        keys.press(1);
        expect(keys.dir).toBe(1);
        keys.release(1);
        expect(keys.dir).toBe(-1);
        keys.release(-1);
        expect(keys.dir).toBe(0);
    });

    it('同じ向きを何度押しても重ならず、clear で全部離す', () => {
        const keys = createKeyDirection();
        keys.press(1);
        keys.press(1);
        keys.release(1);
        expect(keys.dir).toBe(0);
        keys.press(-1);
        keys.clear();
        expect(keys.dir).toBe(0);
    });

    it('← → と A D が向きになる。ほかのキーは 0', () => {
        expect(directionOfKey('ArrowLeft')).toBe(-1);
        expect(directionOfKey('KeyA')).toBe(-1);
        expect(directionOfKey('ArrowRight')).toBe(1);
        expect(directionOfKey('KeyD')).toBe(1);
        expect(directionOfKey('Space')).toBe(0);
        expect(directionOfKey('ArrowUp')).toBe(0);
    });
});

describe('マウス・タッチの位置と、タップ', () => {
    const rect = { left: 100, width: 180 };

    it('画面の x を、盤の x（0〜360）にする。はみ出しは端に寄せる', () => {
        expect(toFieldX(100, rect, 360)).toBe(0);
        expect(toFieldX(190, rect, 360)).toBe(180);
        expect(toFieldX(280, rect, 360)).toBe(360);
        expect(toFieldX(0, rect, 360)).toBe(0);
        expect(toFieldX(999, rect, 360)).toBe(360);
        expect(toFieldX(50, { left: 0, width: 0 }, 360)).toBe(180);
    });

    it('ほとんど動かさずにすぐ離すとタップ（打ち出す）', () => {
        const tap = createTap();
        tap.down(100, 100, 0);
        tap.move(102, 101);
        expect(tap.up(103, 101, 120)).toBe(true);
    });

    it('ドラッグしたあとの離し・長く押したあとの離しは、タップではない', () => {
        const tap = createTap();
        tap.down(100, 100, 0);
        tap.move(100 + TAP_DISTANCE + 5, 100);
        tap.move(100, 100);   // 元に戻っても、動かした事実は残る
        expect(tap.up(100, 100, 100)).toBe(false);
        tap.down(100, 100, 0);
        expect(tap.up(100, 100, TAP_MS + 50)).toBe(false);
    });

    it('cancel すると、離してもタップにならない。押していないときの up は false', () => {
        const tap = createTap();
        expect(tap.up(1, 1, 1)).toBe(false);
        tap.down(0, 0, 0);
        expect(tap.active).toBe(true);
        tap.cancel();
        expect(tap.active).toBe(false);
        expect(tap.up(0, 0, 10)).toBe(false);
    });
});
