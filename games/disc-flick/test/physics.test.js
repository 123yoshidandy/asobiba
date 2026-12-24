import { describe, it, expect } from 'vitest';
import { runShot, aimAt, discValue, tally, startPoint, normalizeShot, DISC_R, RING15, BOARD_R } from '../public/js/physics.js';

const shot = (pos, aim, power) => ({ pos, aim, power });

describe('弾く位置と向き', () => {
    it('席0は下の弧、席1は180度回した所から弾く', () => {
        const a = startPoint(0, 0.5);
        const b = startPoint(1, 0.5);
        expect(a.y).toBeGreaterThan(0);
        expect([b.x, b.y]).toEqual([-a.x, -a.y]);
        expect(Math.sqrt(a.x * a.x + a.y * a.y)).toBeCloseTo(BOARD_R, 6);
    });

    it('範囲の外の打ち方は断る', () => {
        for (const bad of [{ pos: 2, aim: 0, power: 0 }, { pos: 0, aim: NaN, power: 0 }, { pos: 0, aim: 0, power: -1 }, null]) {
            expect(normalizeShot(bad).error).toBeTruthy();
        }
    });
});

describe('裁き', () => {
    it('相手の円盤がなければ、15点の輪にかかる所まで入れる', () => {
        expect(runShot([], shot(0, 0, 0.3), 0, 1).valid).toBe(false);
        const ok = runShot([], shot(0, 0, 0.44), 0, 1);
        expect(ok.valid).toBe(true);
        expect(ok.discs).toHaveLength(1);
        expect(ok.discs[0].y - DISC_R).toBeLessThanOrEqual(RING15);
    });

    it('ちょうどの強さで中心の穴に入る', () => {
        const r = runShot([], shot(0, 0, 0.47), 0, 1);
        expect(r.holes).toEqual([{ id: 1, seat: 0 }]);
        expect(r.discs).toEqual([]);
    });

    it('相手の円盤があるのに当てなければ反則で、弾いた円盤は残らない', () => {
        const enemy = [{ id: 1, seat: 1, x: 420, y: -200 }];
        const r = runShot(enemy, shot(0, -0.25, 0.42), 0, 2);
        expect(r.valid).toBe(false);
        expect(r.removed).toContainEqual({ id: 2, seat: 0, reason: 'foul' });
        expect(r.discs).toEqual(enemy);
    });

    it('相手の円盤に当てれば正しい打ち', () => {
        const r = runShot([{ id: 1, seat: 1, x: 90, y: -120 }], shot(-0.3, aimAt(0, -0.3, 90, -120), 0.55), 0, 2);
        expect(r.valid).toBe(true);
    });

    it('同じ打ち方は、いつも同じ結果になる', () => {
        const discs = [{ id: 1, seat: 1, x: 90, y: -120 }, { id: 2, seat: 0, x: -200, y: 80 }];
        const a = runShot(discs, shot(0.2, -0.1, 0.8), 0, 3);
        expect(runShot(discs, shot(0.2, -0.1, 0.8), 0, 3)).toEqual(a);
        expect(JSON.parse(JSON.stringify(a))).toEqual(a);
    });
});

describe('点', () => {
    it('線にかかった円盤は、低いほうの点', () => {
        expect(discValue({ x: 0, y: RING15 - DISC_R - 1 })).toBe(15);
        expect(discValue({ x: 0, y: RING15 - DISC_R + 1 })).toBe(10);
        expect(discValue({ x: 700, y: 0 })).toBe(5);
    });

    it('穴の20点と盤の点を足す', () => {
        expect(tally([{ seat: 1, x: 0, y: 170 }], [2, 0])).toEqual([40, 15]);
    });
});
