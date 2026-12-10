import { describe, it, expect } from 'vitest';
import {
    simulate, kineticEnergy, traceAim, afterContact, canPlaceCue, unit, speedOf,
    TABLE_W, TABLE_H, R, POCKETS, HEAD_SPOT, FRAME_RATE
} from '../public/js/physics.js';
import { createRandom } from '../public/js/random.js';

// 手球（0）と、指定した的球だけがある盤。ほかのボールは落ちた扱い
const board = (cue, others = {}) => Array.from({ length: 10 }, (_, id) => {
    const p = id === 0 ? cue : others[id];
    return p ? { id, x: p.x, y: p.y, out: false } : { id, x: 0, y: 0, out: true };
});
const up = { dx: 0, dy: -1 };

describe('物理：決定的', () => {
    it('同じ入力からは、同じ結果と軌道になる', () => {
        const balls = board({ x: 63.5, y: 190 }, { 1: { x: 63.5, y: 80 }, 2: { x: 70, y: 70 }, 9: { x: 57, y: 70 } });
        const shot = { ...unit(0.01, -1), power: 100, spin: 1 };
        const a = simulate(balls, shot, { record: true });
        const b = simulate(balls, shot, { record: true });
        expect(a).toEqual(b);
        expect(a.track.n).toBeGreaterThan(30);
    });

    it('入力の盤面は書き換えない', () => {
        const balls = board({ x: 63.5, y: 190 }, { 1: { x: 63.5, y: 80 } });
        const before = JSON.stringify(balls);
        simulate(balls, { ...up, power: 80, spin: 0 });
        expect(JSON.stringify(balls)).toBe(before);
    });

    it('強さと速さは単調で、最小と最大が決まっている', () => {
        expect(speedOf(1)).toBeLessThan(speedOf(50));
        expect(speedOf(50)).toBeLessThan(speedOf(100));
        expect(speedOf(100)).toBe(600);
    });

    it('時間切れでも止まる（1打は有限）', () => {
        const r = simulate(board({ x: 63.5, y: 190 }), { ...up, power: 100, spin: 0 });
        expect(r.steps).toBeLessThan(240 * 45);
    });
});

describe('物理：クッション・エネルギー・運動量', () => {
    it('どの勢いで打っても、ボールはクッションを抜けない', () => {
        const random = createRandom(7);
        for (let k = 0; k < 40; k++) {
            const balls = board({ x: 20 + random() * 87, y: 30 + random() * 190 }, {
                1: { x: 30 + random() * 60, y: 30 + random() * 190 },
                2: { x: 30 + random() * 60, y: 30 + random() * 190 },
                9: { x: 30 + random() * 60, y: 30 + random() * 190 }
            });
            // 重なる配置は避ける
            if (balls.some((a, i) => !a.out && balls.some((b, j) => j > i && !b.out && Math.hypot(a.x - b.x, a.y - b.y) < 2 * R + 0.1))) continue;
            const angle = random() * Math.PI * 2;
            const shot = { dx: Math.cos(angle), dy: Math.sin(angle), power: 1 + Math.floor(random() * 100), spin: [-1, 0, 1][k % 3] };
            simulate(balls, shot, {
                onStep: (step, { x, y, out }) => {
                    for (let i = 0; i < 10; i++) {
                        if (out[i]) continue;
                        if (x[i] < R - 1e-6 || x[i] > TABLE_W - R + 1e-6 || y[i] < R - 1e-6 || y[i] > TABLE_H - R + 1e-6) {
                            throw new Error(`ボール ${i} が盤の外（${x[i]}, ${y[i]}）`);
                        }
                    }
                }
            });
        }
    });

    it('運動エネルギーは増えない（打点がフォロー・ドローでも）', () => {
        const random = createRandom(11);
        for (let k = 0; k < 40; k++) {
            const balls = board({ x: 63.5, y: 200 }, {
                1: { x: 50 + random() * 28, y: 110 + random() * 40 },
                2: { x: 50 + random() * 28, y: 60 + random() * 30 },
                3: { x: 20 + random() * 90, y: 100 + random() * 50 }
            });
            if (balls.some((a, i) => !a.out && balls.some((b, j) => j > i && !b.out && Math.hypot(a.x - b.x, a.y - b.y) < 2 * R + 0.1))) continue;
            const angle = -Math.PI / 2 + (random() - 0.5) * 0.5;
            const shot = { dx: Math.cos(angle), dy: Math.sin(angle), power: 20 + Math.floor(random() * 81), spin: [-1, 0, 1][k % 3] };
            let previous = 0.5 * speedOf(shot.power) ** 2;
            const start = previous;
            simulate(balls, shot, {
                onStep: (step, { vx, vy }) => {
                    const ke = kineticEnergy(vx, vy);
                    if (ke > previous + 1e-6) throw new Error(`エネルギーが増えた（${step} ステップ：${previous} → ${ke}、打点 ${shot.spin}）`);
                    previous = ke;
                }
            });
            expect(previous).toBeLessThanOrEqual(start);
        }
    });

    it('真正面の衝突の前後で、運動量が保存される（1ステップ分の摩擦で減るだけ）', () => {
        const balls = board({ x: 63.5, y: 150 }, { 1: { x: 63.5, y: 100 } });
        let previous = null;
        let before = null;
        let after = null;
        simulate(balls, { ...up, power: 60, spin: 0 }, {
            onStep: (step, { vy }) => {
                const p = -(vy[0] + vy[1]); // 上向きの運動量の合計（質量 1）
                if (after === null && vy[1] !== 0) {
                    before = previous;
                    after = p;
                }
                previous = p;
            }
        });
        expect(before).toBeGreaterThan(300);
        expect(after).toBeLessThanOrEqual(before + 1e-9);
        expect(after).toBeGreaterThan(before * 0.99);
    });

    it('並んだボールの列を真っ直ぐ押すとき、合計の運動量は（クッションに当たる前は）増えない', () => {
        const balls = board({ x: 63.5, y: 200 }, { 1: { x: 63.5, y: 150 }, 2: { x: 63.5, y: 120 } });
        let previous = Infinity;
        let touched = false;
        simulate(balls, { ...up, power: 70, spin: 0 }, {
            onStep: (step, { y, vy, out }) => {
                for (let k = 0; k < 3; k++) if (!out[k] && y[k] < R + 0.5) touched = true;
                if (touched) return;
                const p = -(vy[0] + vy[1] + vy[2]);
                if (p > previous + 1e-6) throw new Error(`運動量が増えた ${previous} → ${p}`);
                previous = p;
            }
        });
        expect(touched).toBe(true);
    });
});

describe('物理：ポケット・衝突・回転', () => {
    it('ポケットの口に入ったボールは落ちる（手球でも的球でも）', () => {
        const r = simulate(board({ x: 100, y: 224 }), { ...unit(27, 30), power: 40, spin: 0 });
        expect(r.potted).toEqual([0]);
        expect(r.balls[0].out).toBe(true);
        // 的球：ゴースト（当たる位置）から、斜めの角のポケットへ
        const target = { x: 24, y: 24 };
        const toCorner = unit(-target.x, -target.y);
        const ghost = { x: target.x - toCorner.dx * 2 * R, y: target.y - toCorner.dy * 2 * R };
        const cue = { x: ghost.x + 40, y: ghost.y + 40 };
        const r2 = simulate(board(cue, { 4: target }), { ...unit(ghost.x - cue.x, ghost.y - cue.y), power: 55, spin: 0 });
        expect(r2.firstContact).toBe(4);
        expect(r2.potted).toEqual([4]);
    });

    it('口を外れたボールは、クッションで跳ね返って落ちない', () => {
        const r = simulate(board({ x: 63.5, y: 200 }), { dx: 1, dy: 0, power: 30, spin: 0 });
        expect(r.potted).toEqual([]);
        expect(r.balls[0].x).toBeLessThanOrEqual(TABLE_W - R + 1e-6);
    });

    it('手球が最初に当たったボールを記録する。何にも当たらなければ null', () => {
        const hit = simulate(board({ x: 63.5, y: 200 }, { 5: { x: 63.5, y: 120 } }), { ...up, power: 50, spin: 0 });
        expect(hit.firstContact).toBe(5);
        const miss = simulate(board({ x: 63.5, y: 200 }, { 5: { x: 20, y: 40 } }), { dx: 1, dy: 0, power: 30, spin: 0 });
        expect(miss.firstContact).toBe(null);
    });

    it('真正面に当てた直後の手球：ストップはほぼ止まり、フォローは前へ、ドローは後ろへ動く', () => {
        // 当たった直後（的球が動き出したステップ）の、手球の上向きの速さ
        const after = (spin) => {
            let v = null;
            simulate(board({ x: 63.5, y: 200 }, { 5: { x: 63.5, y: 130 } }), { ...up, power: 55, spin }, {
                onStep: (step, { vy }) => { if (v === null && vy[5] !== 0) v = -vy[0]; }
            });
            return v;
        };
        const stop = after(0);
        const follow = after(1);
        const draw = after(-1);
        expect(Math.abs(stop)).toBeLessThan(15);
        expect(follow).toBeGreaterThan(stop + 20);
        expect(draw).toBeLessThan(stop - 20);
    });

    it('軌道は、止まったあとの盤面に終わる。落ちたボールは out のコマを持つ', () => {
        const target = { x: 24, y: 24 };
        const toCorner = unit(-target.x, -target.y);
        const ghost = { x: target.x - toCorner.dx * 2 * R, y: target.y - toCorner.dy * 2 * R };
        const cue = { x: ghost.x + 40, y: ghost.y + 40 };
        const r = simulate(board(cue, { 4: target }), { ...unit(ghost.x - cue.x, ghost.y - cue.y), power: 55, spin: 0 }, { record: true });
        const t4 = r.track.tracks.find(t => t.id === 4);
        expect(t4.out).toBeGreaterThan(0);
        expect(POCKETS[t4.pocket].x).toBe(0);
        const t0 = r.track.tracks.find(t => t.id === 0);
        const last = t0.p.length / 2 - 1;
        expect(Math.abs(t0.p[last * 2] / 10 - r.balls[0].x)).toBeLessThan(0.2);
        expect(Math.abs(t0.p[last * 2 + 1] / 10 - r.balls[0].y)).toBeLessThan(0.2);
        expect(r.track.events.some(e => e[1] === 0)).toBe(true);
        expect(r.track.events.some(e => e[1] === 2)).toBe(true);
        expect(FRAME_RATE).toBe(30);
    });
});

describe('狙いの計算と手球の置き場所', () => {
    it('最初に当たるボールと、当たったあとの向きが出る', () => {
        const trace = traceAim([{ id: 3, x: 63.5, y: 120 }], 63.5, 200, 0, -1);
        expect(trace.kind).toBe('ball');
        expect(trace.ball).toBe(3);
        expect(trace.y).toBeCloseTo(120 + 2 * R, 5);
        const after = afterContact(0, -1, trace.nx, trace.ny);
        expect(after.target.dy).toBeCloseTo(-1, 5);
        expect(after.cue).toBe(null);
        // 外れるときは、クッション
        expect(traceAim([{ id: 3, x: 20, y: 120 }], 63.5, 200, 0, -1).kind).toBe('cushion');
    });

    it('手球は、ほかのボール・ポケットの口・盤の外には置けない。ブレイクはヘッドストリングの手前だけ', () => {
        const balls = board({ x: 63.5, y: 200 }, { 1: { x: 63.5, y: 100 } });
        expect(canPlaceCue(balls, 40, 150)).toBe(true);
        expect(canPlaceCue(balls, 63.5, 100 + 2 * R - 1)).toBe(false);
        expect(canPlaceCue(balls, 1, 1)).toBe(false);
        expect(canPlaceCue(balls, 0, TABLE_H / 2)).toBe(false);
        expect(canPlaceCue(balls, -5, 100)).toBe(false);
        expect(canPlaceCue(balls, Number.NaN, 100)).toBe(false);
        expect(canPlaceCue(balls, 40, HEAD_SPOT.y - 20, { kitchen: true })).toBe(false);
        expect(canPlaceCue(balls, 40, HEAD_SPOT.y + 10, { kitchen: true })).toBe(true);
    });
});
