import { describe, it, expect } from 'vitest';
import { layoutThrow, dieKeyframes, outIndexOf, bowlShake, FLOOR_R, OUT_R } from '../public/js/bowl.js';

const throwOf = (dice, out = false, attempt = 1, seat = 0) => ({ seat, dice, out, attempt, hand: null });

describe('お椀の中のサイコロの置き場所', () => {
    it('同じ振りなら、描き直しても同じ場所。別の振りなら別の場所', () => {
        const a = layoutThrow(throwOf([1, 2, 3]), 2);
        expect(layoutThrow(throwOf([1, 2, 3]), 2)).toEqual(a);
        expect(layoutThrow(throwOf([4, 5, 6]), 2)).not.toEqual(a);
        expect(layoutThrow(throwOf([1, 2, 3]), 3)).not.toEqual(a);
    });

    it('お椀の底の中に収まり、サイコロ同士が大きく重ならない', () => {
        for (let i = 1; i <= 200; i++) {
            const spots = layoutThrow(throwOf([1 + (i % 6), 1 + ((i * 3) % 6), 1 + ((i * 5) % 6)], false, 1 + (i % 3), i % 4), i);
            spots.forEach(s => {
                expect(s.out).toBe(false);
                expect(Math.hypot(s.x, s.y)).toBeLessThan(FLOOR_R);
            });
            for (let a = 0; a < 3; a++) for (let b = a + 1; b < 3; b++) {
                expect(Math.hypot(spots[a].x - spots[b].x, spots[a].y - spots[b].y)).toBeGreaterThan(0.18);
            }
        }
    });

    it('お椀から出たときは、1個がお椀の外（下側）に落ちる', () => {
        for (let i = 1; i <= 60; i++) {
            const last = throwOf([1 + (i % 6), 2, 1 + ((i * 5) % 6)], true, 1 + (i % 3));
            const spots = layoutThrow(last, i);
            const outs = spots.filter(s => s.out);
            expect(outs).toHaveLength(1);
            expect(spots[outIndexOf(last)].out).toBe(true);
            expect(Math.hypot(outs[0].x, outs[0].y)).toBeCloseTo(OUT_R, 5);
            expect(outs[0].y).toBeGreaterThan(0);
        }
        expect(outIndexOf(throwOf([1, 2, 3]))).toBe(-1);
    });
});

describe('転がりの動き', () => {
    it('上から落ちて、止まる場所（0, 0）で終わる。時間の順に並び、0〜1に収まる', () => {
        const finals = layoutThrow(throwOf([2, 3, 5]), 1);
        finals.forEach((final, index) => {
            const frames = dieKeyframes({ index, final, S: 300, seed: 7 });
            expect(frames[0].offset).toBe(0);
            expect(frames.at(-1)).toMatchObject({ offset: 1, opacity: 1 });
            expect(frames.at(-1).transform).toMatch(/translate\(0\.0px, 0\.0px\) rotate\(0deg\) scale\(1\)/);
            frames.forEach((f, i) => { if (i) expect(f.offset).toBeGreaterThan(frames[i - 1].offset); });
            expect(frames[0].transform).toMatch(/scale\(1\.9\)/); // 高いところから
        });
    });

    it('お椀から出る動きは、ふちを越えて、外で止まる（途中で外側に出る）', () => {
        const last = throwOf([2, 3, 5], true);
        const finals = layoutThrow(last, 1);
        const i = outIndexOf(last);
        const frames = dieKeyframes({ index: i, final: finals[i], S: 300, seed: 3 });
        expect(frames.length).toBeGreaterThan(6);
        expect(frames.at(-1).transform).toMatch(/translate\(0\.0px, 0\.0px\)/);
    });

    it('同じシードなら同じ動き。お椀のゆれは、元の位置に戻る', () => {
        const final = { x: 0.1, y: 0.1, rot: 0, out: false };
        expect(dieKeyframes({ index: 0, final, S: 300, seed: 9 })).toEqual(dieKeyframes({ index: 0, final, S: 300, seed: 9 }));
        const shake = bowlShake(5, 300);
        expect(shake[0].transform).toBe(shake.at(-1).transform);
    });
});
