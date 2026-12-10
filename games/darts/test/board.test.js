import { describe, it, expect } from 'vitest';
import { scoreAt, landing, aimPoint, ORDER, breathSpread, SPREAD_MIN_HUMAN, SPREAD_MAX_HUMAN, BREATH_SECONDS, R_TRIPLE_IN, R_TRIPLE_OUT, R_DOUBLE_IN, R_DOUBLE_OUT } from '../public/js/board.js';

describe('ボードの得点', () => {
    it('真上は 20、時計回りに 1・18・4…の順になる', () => {
        expect(scoreAt(0, -50).number).toBe(20);
        ORDER.forEach((n, i) => {
            const a = i * 18 * Math.PI / 180;
            expect(scoreAt(Math.sin(a) * 50, -Math.cos(a) * 50).number).toBe(n);
        });
    });

    it('シングル・ダブル・トリプルの輪の範囲で倍率が変わる', () => {
        const at = (r) => scoreAt(0, -r);
        expect(at(60)).toMatchObject({ ring: 'single', mult: 1, points: 20 });
        expect(at(R_TRIPLE_IN + 1)).toMatchObject({ ring: 'triple', mult: 3, points: 60, label: 'T20' });
        expect(at(R_TRIPLE_OUT + 1)).toMatchObject({ ring: 'single', points: 20 });
        expect(at(R_DOUBLE_IN + 1)).toMatchObject({ ring: 'double', mult: 2, points: 40, label: 'D20' });
        expect(at(R_DOUBLE_OUT + 1)).toMatchObject({ ring: 'miss', points: 0 });
    });

    it('ブル：外側は 25 点、内側は 50 点（ダブルとして数える）', () => {
        expect(scoreAt(0, 10)).toMatchObject({ ring: 'outer-bull', points: 25, mult: 1 });
        expect(scoreAt(0, 0)).toMatchObject({ ring: 'bull', points: 50, mult: 2 });
    });

    it('セグメントの境目（9度）は、時計回りの次の数字になる', () => {
        // 20 の右の境目（9 度）から少し右は 1、少し左は 20
        const edge = 9 * Math.PI / 180;
        expect(scoreAt(Math.sin(edge + 0.01) * 60, -Math.cos(edge + 0.01) * 60).number).toBe(1);
        expect(scoreAt(Math.sin(edge - 0.01) * 60, -Math.cos(edge - 0.01) * 60).number).toBe(20);
    });

    it('aimPoint の場所は、狙った数字と輪に当たる', () => {
        for (const n of ORDER) {
            expect(scoreAt(aimPoint('T', n).x, aimPoint('T', n).y)).toMatchObject({ ring: 'triple', number: n });
            expect(scoreAt(aimPoint('D', n).x, aimPoint('D', n).y)).toMatchObject({ ring: 'double', number: n });
            expect(scoreAt(aimPoint('S', n).x, aimPoint('S', n).y)).toMatchObject({ ring: 'single', number: n });
        }
        expect(scoreAt(aimPoint('BULL').x, aimPoint('BULL').y).ring).toBe('bull');
        expect(scoreAt(aimPoint('OB').x, aimPoint('OB').y).ring).toBe('outer-bull');
    });
});

describe('投げる位置（狙い・ばらつき・シード）', () => {
    it('同じ入力から、同じ位置になる', () => {
        expect(landing(10, -20, 30, 12345)).toEqual(landing(10, -20, 30, 12345));
        expect(landing(10, -20, 30, 12345)).not.toEqual(landing(10, -20, 30, 12346));
    });

    it('ばらつきの円の中に収まり、円の外へは出ない', () => {
        for (let seed = 1; seed < 300; seed++) {
            const p = landing(0, 0, 25, seed);
            expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(25.01);
        }
    });

    it('円を小さくするほど、狙いに近づく', () => {
        const mean = (spread) => {
            let sum = 0;
            for (let seed = 1; seed <= 200; seed++) { const p = landing(0, 0, spread, seed); sum += Math.hypot(p.x, p.y); }
            return sum / 200;
        };
        expect(mean(10)).toBeLessThan(mean(30));
        expect(mean(30)).toBeLessThan(mean(60));
    });
});

describe('ばらつきの円（時間とともに小さくなる）', () => {
    it('最大から始まり、半周期で最小になり、1周期で最大に戻る', () => {
        expect(breathSpread(0)).toBeCloseTo(SPREAD_MAX_HUMAN);
        expect(breathSpread(BREATH_SECONDS / 2)).toBeCloseTo(SPREAD_MIN_HUMAN);
        expect(breathSpread(BREATH_SECONDS)).toBeCloseTo(SPREAD_MAX_HUMAN);
    });

    it('最大の途中は、時間とともに単調に小さくなる', () => {
        let prev = Infinity;
        for (let t = 0; t <= BREATH_SECONDS / 2; t += 0.1) {
            const v = breathSpread(t);
            expect(v).toBeLessThanOrEqual(prev + 1e-9);
            prev = v;
        }
    });
});
