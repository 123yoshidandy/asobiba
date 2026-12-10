import { describe, it, expect } from 'vitest';
import { finishRoute, nextAim } from '../public/js/checkout.js';

const labels = (route) => route?.map(d => d.label);

describe('チェックアウトの表', () => {
    it('ダブルアウト：定番の上がり', () => {
        expect(labels(finishRoute(170, 3, true))).toEqual(['T20', 'T20', 'BULL']);
        expect(labels(finishRoute(40, 3, true))).toEqual(['D20']);
        expect(labels(finishRoute(100, 3, true))).toEqual(['T20', 'D20']);
        expect(labels(finishRoute(50, 3, true))).toEqual(['BULL']);
        expect(labels(finishRoute(2, 3, true))).toEqual(['D1']);
    });

    it('ダブルアウト：最後は必ずダブル（かインナーブル）。合計はちょうど残りになる', () => {
        for (let rem = 2; rem <= 170; rem++) {
            const route = finishRoute(rem, 3, true);
            if (!route) continue;
            expect(route.reduce((a, d) => a + d.points, 0)).toBe(rem);
            expect(route.at(-1).double).toBe(true);
            expect(route.length).toBeLessThanOrEqual(3);
        }
    });

    it('3 本では上がれない数（ボギーナンバー）は null', () => {
        for (const rem of [169, 168, 166, 165, 163, 162, 159, 171, 180]) expect(finishRoute(rem, 3, true), String(rem)).toBeNull();
        expect(finishRoute(1, 3, true)).toBeNull();
    });

    it('ダブルアウトなしなら、1 本でもよい（60 は T20、1 は S1）', () => {
        expect(labels(finishRoute(60, 3, false))).toEqual(['T20']);
        expect(labels(finishRoute(1, 3, false))).toEqual(['S1']);
        expect(labels(finishRoute(180, 3, false))).toEqual(['T20', 'T20', 'T20']);
        expect(finishRoute(181, 3, false)).toBeNull();
    });

    it('残りの本数が少ないと、その本数で上がれる列だけを返す', () => {
        expect(finishRoute(100, 1, true)).toBeNull();
        expect(labels(finishRoute(100, 2, true))).toEqual(['T20', 'D20']);
    });

    it('次の狙い：上がれる列があれば、その最初。なければ次の番に上がりやすい残りを作る', () => {
        expect(nextAim(40, 1, true)).toMatchObject({ label: 'D20', finish: true });
        const a = nextAim(33, 1, true); // 1 本では上がれない。残りを偶数にして 32（D16）を作る
        expect(a.finish).toBe(false);
        expect(33 - a.points).toBe(32);
        // 大きい残りは、トリプル 20 から
        expect(nextAim(301, 3, true).label).toBe('T20');
    });

    it('ダブルアウトで残り 1 を作る狙いは選ばない', () => {
        for (let rem = 3; rem <= 60; rem++) {
            const a = nextAim(rem, 1, true);
            expect(rem - a.points, `rem ${rem}`).not.toBe(1);
            expect(rem - a.points, `rem ${rem}`).toBeGreaterThanOrEqual(0);
        }
    });
});
