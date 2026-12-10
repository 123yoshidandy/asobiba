import { describe, it, expect } from 'vitest';
import { scoreGame, progress, marksOf } from '../public/js/scoring.js';

const totals = (rolls) => scoreGame(rolls).total;

describe('スコアの計算', () => {
    it('パーフェクト（12 投のストライク）は 300 点', () => {
        const s = scoreGame(Array(12).fill(10));
        expect(s.total).toBe(300);
        expect(s.complete).toBe(true);
        expect(s.frames.map(f => f.total)).toEqual([30, 60, 90, 120, 150, 180, 210, 240, 270, 300]);
        expect(s.frames[9].rolls).toEqual([10, 10, 10]);
    });

    it('全部ガターは 0 点、全部スペア（5・5 と最後の 5）は 150 点', () => {
        expect(totals(Array(20).fill(0))).toBe(0);
        expect(scoreGame(Array(20).fill(0)).complete).toBe(true);
        expect(totals(Array(21).fill(5))).toBe(150);
    });

    it('ストライク・スペアのボーナス（よくある例の 167 点）', () => {
        const rolls = [10, 7, 3, 9, 0, 10, 0, 8, 8, 2, 0, 6, 10, 10, 10, 8, 1];
        const s = scoreGame(rolls);
        expect(s.frames.map(f => f.score)).toEqual([20, 19, 9, 18, 8, 10, 6, 30, 28, 19]);
        expect(s.total).toBe(167);
        expect(s.complete).toBe(true);
    });

    it('ストライクは次の 2 投、スペアは次の 1 投が決まるまで、得点が決まらない', () => {
        let s = scoreGame([10]);
        expect(s.frames[0].score).toBeNull();
        expect(s.total).toBe(0);
        s = scoreGame([10, 3]);
        expect(s.frames[0].score).toBeNull();
        s = scoreGame([10, 3, 4]);
        expect(s.frames[0].score).toBe(17);
        expect(s.frames[1].score).toBe(7);
        expect(s.total).toBe(24);
        s = scoreGame([6, 4]);
        expect(s.frames[0].score).toBeNull();
        s = scoreGame([6, 4, 5]);
        expect(s.frames[0].score).toBe(15);
        expect(s.frames[0].total).toBe(15);
        expect(s.frames[1].total).toBeNull();
        expect(s.total).toBe(15);
    });

    it('前のフレームが決まっていないと、あとのフレームの合計も決まらない', () => {
        const s = scoreGame([10, 10, 3, 4]);
        expect(s.frames.map(f => f.total)).toEqual([23, 40, 47, null, null, null, null, null, null, null]);
    });

    it('10 フレーム目：ストライクかスペアなら 3 投、そうでなければ 2 投で終わる', () => {
        const nine = Array(18).fill(0);
        expect(scoreGame([...nine, 3, 4]).complete).toBe(true);
        expect(scoreGame([...nine, 3, 7]).complete).toBe(false);
        expect(scoreGame([...nine, 3, 7, 5]).total).toBe(15);
        expect(scoreGame([...nine, 3, 7, 5]).complete).toBe(true);
        expect(scoreGame([...nine, 10, 4]).complete).toBe(false);
        expect(scoreGame([...nine, 10, 4, 5]).total).toBe(19);
        expect(scoreGame([...nine, 10, 10, 10]).total).toBe(30);
    });
});

describe('次の 1 投の局面', () => {
    it('はじめは 1 フレーム目の 1 投目で、ピンは 10 本', () => {
        expect(progress([])).toEqual({ frame: 0, roll: 0, fresh: true, remaining: 10, done: false });
    });

    it('1 投目のあとは同じフレームの 2 投目（残りのピン）、ストライクなら次のフレーム', () => {
        expect(progress([7])).toEqual({ frame: 0, roll: 1, fresh: false, remaining: 3, done: false });
        expect(progress([10])).toEqual({ frame: 1, roll: 0, fresh: true, remaining: 10, done: false });
        expect(progress([7, 2])).toEqual({ frame: 1, roll: 0, fresh: true, remaining: 10, done: false });
    });

    it('10 フレーム目：ストライクのあとはピンを立て直し、スペアのあとも立て直す', () => {
        const nine = Array(18).fill(0);
        expect(progress([...nine, 10])).toEqual({ frame: 9, roll: 1, fresh: true, remaining: 10, done: false });
        expect(progress([...nine, 10, 10])).toEqual({ frame: 9, roll: 2, fresh: true, remaining: 10, done: false });
        expect(progress([...nine, 10, 4])).toEqual({ frame: 9, roll: 2, fresh: false, remaining: 6, done: false });
        expect(progress([...nine, 4, 6])).toEqual({ frame: 9, roll: 2, fresh: true, remaining: 10, done: false });
        expect(progress([...nine, 4, 3]).done).toBe(true);
        expect(progress([...nine, 10, 4, 6]).done).toBe(true);
    });
});

describe('表の記号', () => {
    it('X・/・-・数字', () => {
        expect(marksOf([10])).toEqual(['X']);
        expect(marksOf([7, 3])).toEqual(['7', '/']);
        expect(marksOf([0, 0])).toEqual(['-', '-']);
        expect(marksOf([0, 10])).toEqual(['-', '/']);
        expect(marksOf([10, 10, 10], true)).toEqual(['X', 'X', 'X']);
        expect(marksOf([10, 6, 4], true)).toEqual(['X', '6', '/']);
        expect(marksOf([3, 7, 10], true)).toEqual(['3', '/', 'X']);
        expect(marksOf([10, 0, 5], true)).toEqual(['X', '-', '5']);
    });
});
