import { describe, it, expect } from 'vitest';
import { createGame, step, advanceTo, applyCommand, snapshot, fromSnapshot } from '../public/js/game.js';
import { FP, W, H, MAX_PUCK, R_PUCK, R_MALLET, SERVE_FRAMES, GOAL_FRAMES, STALL_FRAMES } from '../public/js/table.js';

const humans = [{ name: 'A' }, { name: 'B' }];
const fresh = (options = {}) => {
    const g = createGame(humans, { seed: 2, ...options });
    advanceTo(g, SERVE_FRAMES + 1);          // サーブの待ちが終わって、プレー中
    return g;
};
const put = (g, x, y, vx = 0, vy = 0) => Object.assign(g.puck, { x: x * FP, y: y * FP, vx: vx * FP, vy: vy * FP });

describe('始まり', () => {
    it('サーブの待ちのあいだ、パックは動かない。待ちが終わるとプレー中になる', () => {
        const g = createGame(humans, { seed: 2 });
        const p0 = { ...g.puck };
        advanceTo(g, SERVE_FRAMES - 1);
        expect(g.phase).toBe('serve');
        expect(g.puck).toEqual(p0);
        advanceTo(g, SERVE_FRAMES);
        expect(g.phase).toBe('play');
    });
    it('マレットの目標は自分の半分に収まる', () => {
        const g = fresh();
        applyCommand(g, { type: 'move', seat: 0, x: 300, y: 100 });
        expect(g.mallets[0].ty).toBeGreaterThanOrEqual(500 * FP);
        applyCommand(g, { type: 'move', seat: 1, x: -50, y: 900 });
        expect(g.mallets[1].ty).toBeLessThanOrEqual(500 * FP);
        expect(g.mallets[1].tx).toBeGreaterThanOrEqual(R_MALLET * FP);
    });
    it('マレットは1フレームに動ける距離に上限がある', () => {
        const g = fresh();
        const x0 = g.mallets[0].x;
        applyCommand(g, { type: 'move', seat: 0, x: 60, y: 900 });
        step(g);
        expect(Math.abs(g.mallets[0].x - x0)).toBeLessThanOrEqual(34 * FP + 1);
    });
});

describe('パックの物理', () => {
    it('左右の壁ではね返る', () => {
        const g = fresh();
        put(g, 100, 300, -20, 0);
        advanceTo(g, g.frame + 30);
        expect(g.puck.vx).toBeGreaterThan(0);
        expect(g.puck.x).toBeGreaterThanOrEqual(R_PUCK * FP);
    });
    it('ゴールの外の端の壁ではね返る', () => {
        const g = fresh();
        put(g, 60, 80, 0, -20);
        advanceTo(g, g.frame + 10);
        expect(g.puck.vy).toBeGreaterThan(0);
        expect(g.scores).toEqual([0, 0]);
    });
    it('摩擦で少しずつ遅くなる', () => {
        const g = fresh();
        put(g, 300, 300, 0, 10);
        const v0 = g.puck.vy;
        advanceTo(g, g.frame + 30);
        expect(g.puck.vy).toBeLessThan(v0);
        expect(g.puck.vy).toBeGreaterThan(0);
    });
    it('マレットで強く打つほど速く、最高速を超えない', () => {
        const slow = fresh();
        put(slow, 300, 700, 0, 0);
        slow.mallets[0].x = 300 * FP; slow.mallets[0].tx = 300 * FP;
        slow.mallets[0].y = 770 * FP; slow.mallets[0].ty = 700 * FP;
        advanceTo(slow, slow.frame + 6);
        const fast = fresh();
        put(fast, 300, 700, 0, 0);
        fast.mallets[0].x = 300 * FP; fast.mallets[0].tx = 300 * FP;
        fast.mallets[0].y = 860 * FP; fast.mallets[0].ty = 600 * FP;
        applyCommand(fast, { type: 'move', seat: 0, x: 300, y: 600 });
        advanceTo(fast, fast.frame + 6);
        const speed = (g) => Math.hypot(g.puck.vx, g.puck.vy);
        expect(speed(fast)).toBeGreaterThan(speed(slow));
        expect(speed(fast)).toBeLessThanOrEqual(MAX_PUCK + 1);
    });
    it('最高速のパックも、マレットや壁をすり抜けない', () => {
        const g = fresh();
        put(g, 300, 200, 0, MAX_PUCK / FP);
        g.mallets[0].x = 300 * FP; g.mallets[0].tx = 300 * FP; g.mallets[0].y = 700 * FP; g.mallets[0].ty = 700 * FP;
        let hit = false;
        for (let i = 0; i < 40; i++) {
            step(g);
            if (g.puck.vy < 0) hit = true;
            expect(g.puck.y).toBeLessThanOrEqual(H * FP);
            expect(g.puck.y).toBeGreaterThanOrEqual(-R_PUCK * FP);
        }
        expect(hit).toBe(true);
    });
});

describe('得点と勝ち', () => {
    it('ゴールの口にパックが入ると、入れた席の得点。点を取られた側へサーブ', () => {
        const g = fresh();
        put(g, 300, 40, 0, -30);
        advanceTo(g, g.frame + 10);
        expect(g.scores).toEqual([1, 0]);
        expect(g.phase).toBe('goal');
        advanceTo(g, g.frame + GOAL_FRAMES + 1);
        expect(g.phase).toBe('serve');
        expect(g.serveTo).toBe(1);
        expect(g.puck.y).toBeLessThan(500 * FP);
    });
    it('下のゴールに入れば席1の得点', () => {
        const g = fresh();
        put(g, 300, 960, 0, 30);
        advanceTo(g, g.frame + 10);
        expect(g.scores).toEqual([0, 1]);
    });
    it('先に勝ち点に届いた席の勝ちで、そこで止まる', () => {
        const g = fresh({ points: 5 });
        for (let i = 0; i < 5; i++) {
            advanceTo(g, g.frame + SERVE_FRAMES + GOAL_FRAMES + 5);
            put(g, 300, 40, 0, -30);
            advanceTo(g, g.frame + 10);
        }
        expect(g.phase).toBe('over');
        expect(g.winner).toBe(0);
        const frame = g.frame;
        step(g);
        expect(g.frame).toBe(frame);
        expect(applyCommand(g, { type: 'move', seat: 0, x: 1, y: 1 })).toBe(false);
    });
    it('同じ側に長くとどまったパックは、相手のサーブになる', () => {
        const g = fresh();
        put(g, 300, 800, 0, 0);
        advanceTo(g, g.frame + STALL_FRAMES + 2);
        expect(g.serveTo).toBe(1);
    });
});

describe('状態の写し', () => {
    it('写しから作り直しても、同じように進む', () => {
        const a = fresh();
        put(a, 200, 600, 12, -9);
        advanceTo(a, a.frame + 50);
        const b = fromSnapshot(snapshot(a));
        advanceTo(a, a.frame + 300);
        advanceTo(b, b.frame + 300);
        expect(snapshot(b)).toEqual(snapshot(a));
    });
});
