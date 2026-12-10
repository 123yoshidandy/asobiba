import { describe, it, expect } from 'vitest';
import { HOLES } from '../public/js/courses.js';
import {
    DT, BALL_R, CUP_R, MAX_SHOT_SPEED, STOP_SPEED, sinT, cosT, normalizeAngle, parsePath, pointInPolygon, compileHole, insideCourse, simulateShot
} from '../public/js/physics.js';
import { createRandom } from '../public/js/random.js';

// 長い直線のコース（カップの先に、十分な長さがある）
const lane = (extra = {}) => ({ par: 2, tee: [20, 20], cup: [500, 20], outline: 'M0 0 H1000 V40 H0 Z', route: [[20, 20], [500, 20]], ...extra });
const shoot = (def, start, shot, clock = 0, options) => simulateShot(compileHole(def), { x: start[0], y: start[1] }, shot, clock, options);

describe('図形と三角関数', () => {
    it('sinT・cosT は Math と 1e-9 以内で一致する（実行環境によらない自前の式）', () => {
        for (let a = -20; a <= 20; a += 0.37) {
            expect(Math.abs(sinT(a) - Math.sin(a))).toBeLessThan(1e-9);
            expect(Math.abs(cosT(a) - Math.cos(a))).toBeLessThan(1e-9);
        }
    });

    it('角度は (-π, π] に収め、1/1000 に丸める', () => {
        expect(normalizeAngle(Math.PI * 2 + 0.5)).toBe(0.5);
        expect(normalizeAngle(-Math.PI)).toBe(3.142);
        expect(normalizeAngle(1.23456)).toBe(1.235);
    });

    it('パス（M・L・H・V・Z）を多角形にし、点が中にあるかを調べられる', () => {
        const [poly] = parsePath('M0 0 H10 V10 L0 10 Z');
        expect(poly).toEqual([[0, 0], [10, 0], [10, 10], [0, 10]]);
        expect(pointInPolygon(5, 5, poly)).toBe(true);
        expect(pointInPolygon(15, 5, poly)).toBe(false);
        expect(() => parsePath('M0 0 C1 1 2 2 3 3')).toThrow();
    });
});

describe('ボールの動き', () => {
    it('決定的：同じ入力は、軌道も音の印も、まったく同じ結果になる', () => {
        for (const def of HOLES) {
            const a = shoot(def, def.tee, { angle: -0.4, power: 0.7 }, 37);
            const b = shoot(def, def.tee, { angle: -0.4, power: 0.7 }, 37);
            expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        }
    });

    it('強さに応じて、摩擦で止まるまでの距離が決まる（v²/2μ）', () => {
        const r = shoot(lane(), [20, 20], { angle: 0, power: 0.5 });
        expect(r.result).toBe('rest');
        const v = 0.5 * MAX_SHOT_SPEED;
        expect(r.x - 20).toBeCloseTo((v * v) / (2 * 52), -0.5); // 約 54 ± 1.5
        expect(r.y).toBeCloseTo(20, 5);
    });

    it('壁で跳ね返る：行って戻り、速さは減る', () => {
        const def = lane({ outline: 'M0 0 H100 V40 H0 Z', cup: [10, 5] });
        const r = shoot(def, [20, 20], { angle: 0, power: 0.9 });
        expect(r.hits.some(h => h[1] === 'wall')).toBe(true);
        expect(r.x).toBeLessThan(100 - BALL_R); // 壁の手前で止まる（跳ね返って戻った）
        expect(r.x).toBeGreaterThan(20);
    });

    it('壁を斜めに跳ね返ると、角度が入射角と反射角で対称になる', () => {
        // y=0 の壁に、右上（-45度）へ打つ：壁で反射し、右下へ進む
        const def = lane({ outline: 'M0 0 H1000 V200 H0 Z', cup: [900, 190] });
        const r = shoot(def, [50, 50], { angle: -Math.PI / 4, power: 0.8 }, 0, { record: true });
        const path = r.path;
        const bounce = r.hits.find(h => h[1] === 'wall')[0];
        const bx = path[bounce * 2];
        expect(Math.abs(path[bounce * 2 + 1] - BALL_R)).toBeLessThan(1);
        // 壁に当たった後は、yが増える
        expect(path[(bounce + 5) * 2 + 1]).toBeGreaterThan(path[bounce * 2 + 1]);
        expect(path[(bounce + 5) * 2]).toBeGreaterThan(bx);
    });

    it('すり抜けない：9ホールで、どの向き・強さでも、軌道の全点がコースの中にある', () => {
        const random = createRandom(7);
        for (const def of HOLES) {
            const hole = compileHole(def);
            for (let i = 0; i < 150; i++) {
                const angle = (random() * 2 - 1) * Math.PI;
                const power = 0.1 + random() * 0.9;
                const r = shoot(def, def.tee, { angle, power }, Math.floor(random() * 500));
                expect(r.result, `${def.name} ${angle} ${power}`).not.toBe('oob');
                for (let k = 0; k < r.path.length; k += 2) {
                    if (!insideCourse(hole, r.path[k], r.path[k + 1])) {
                        // 水に入った最後の点だけは、水の中にあってよい（水の領域はコースの中）
                        throw new Error(`${def.name}：コースの外に出た ${r.path[k]},${r.path[k + 1]}（角度 ${angle}・強さ ${power}）`);
                    }
                }
            }
        }
    }, 60000);

    it('エネルギーが増えない：斜面・ブースター・風車のないホールで、速さは刻みごとに減る一方', () => {
        const flat = HOLES.filter(h => !h.slopes && !h.boosters && !h.mills);
        expect(flat.length).toBeGreaterThanOrEqual(5);
        const random = createRandom(11);
        for (const def of flat) {
            for (let i = 0; i < 40; i++) {
                const angle = (random() * 2 - 1) * Math.PI;
                const power = 0.2 + random() * 0.8;
                let last = power * MAX_SHOT_SPEED + 1e-6;
                shoot(def, def.tee, { angle, power }, 0, {
                    record: false,
                    onTick: (vx, vy) => {
                        const v = Math.sqrt(vx * vx + vy * vy);
                        if (v > last + 1e-6) throw new Error(`${def.name}：速さが増えた ${last} → ${v}`);
                        last = v;
                    }
                });
            }
        }
    });

    it('どんな仕掛けでも、速さは上限（220）を超えない', () => {
        const random = createRandom(3);
        let top = 0;
        for (const def of HOLES) {
            for (let i = 0; i < 40; i++) {
                shoot(def, def.tee, { angle: (random() * 2 - 1) * Math.PI, power: 1 }, Math.floor(random() * 300), {
                    record: false, onTick: (vx, vy) => { top = Math.max(top, Math.sqrt(vx * vx + vy * vy)); }
                });
            }
        }
        expect(top).toBeLessThanOrEqual(220 + 1e-6);
    });

    it('止まる：速さが小さくなったら、その場で止まる。無限に動かない', () => {
        for (const def of HOLES) {
            const r = shoot(def, def.tee, { angle: 0.3, power: 1 });
            expect(r.ticks).toBeLessThan(120 * 30);
        }
        let tail = 0;
        shoot(lane(), [20, 20], { angle: 0, power: 0.2 }, 0, { record: false, onTick: (vx, vy) => { tail = Math.sqrt(vx * vx + vy * vy); } });
        expect(tail).toBeLessThanOrEqual(MAX_SHOT_SPEED * 0.2);
        expect(STOP_SPEED).toBeGreaterThan(0);
    });

    it('時間刻みは 1/120 秒で、描画の速さに依存しない（刻みの数で時間が決まる）', () => {
        expect(DT).toBe(1 / 120);
        const r = shoot(lane(), [20, 20], { angle: 0, power: 0.5 });
        // 初速 75、減速 52：止まるまで 75/52 秒ほど
        expect(r.ticks * DT).toBeCloseTo(75 / 52, 0);
        expect(r.clock).toBe(r.ticks);
    });
});

describe('カップ・水たまり・砂・斜面・ブースター・風車', () => {
    it('カップの上をゆっくり通ると入る。速く通り過ぎると入らない', () => {
        // カップの 20 手前から、ちょうどカップで止まる強さ
        const slow = shoot(lane(), [480, 20], { angle: 0, power: 0.31 });
        expect(slow.result).toBe('cup');
        expect([slow.x, slow.y]).toEqual([500, 20]);
        const fast = shoot(lane(), [480, 20], { angle: 0, power: 1 });
        expect(fast.result).toBe('rest'); // 速すぎて通り過ぎる
        expect(fast.x).toBeGreaterThan(500 + CUP_R);
    });

    it('カップの端をかすめるだけでは入らない（半径の外）', () => {
        const r = shoot(lane(), [480, 20 - CUP_R - BALL_R - 2], { angle: 0, power: 0.31 });
        expect(r.result).toBe('rest');
    });

    it('水たまりに入ると「水」で終わる', () => {
        const def = lane({ water: ['M100 0 H140 V40 H100 Z'] });
        const r = shoot(def, [20, 20], { angle: 0, power: 0.8 });
        expect(r.result).toBe('water');
        expect(r.x).toBeGreaterThanOrEqual(100);
        // 水に届かなければ、水ではない
        expect(shoot(def, [20, 20], { angle: 0, power: 0.3 }).result).toBe('rest');
    });

    it('砂では、強く減速する（砂のない場合より、ずっと手前で止まる）', () => {
        const plain = shoot(lane(), [20, 20], { angle: 0, power: 0.8 });
        const sandy = shoot(lane({ sand: ['M60 0 H1000 V40 H60 Z'] }), [20, 20], { angle: 0, power: 0.8 });
        expect(sandy.x).toBeLessThan(plain.x - 60);
        expect(sandy.hits.some(h => h[1] === 'sand')).toBe(true);
    });

    it('斜面では、矢印の向きへ流される', () => {
        const def = lane({ slopes: [{ path: 'M60 0 H1000 V40 H60 Z', ax: 0, ay: 30 }] });
        const r = shoot(def, [20, 10], { angle: 0, power: 0.5 });
        expect(r.y).toBeGreaterThan(10 + 3);
        const up = shoot(lane({ slopes: [{ path: 'M60 0 H1000 V40 H60 Z', ax: -30, ay: 0 }] }), [20, 20], { angle: 0, power: 0.5 });
        const flat = shoot(lane(), [20, 20], { angle: 0, power: 0.5 });
        expect(up.x).toBeLessThan(flat.x);
    });

    it('ブースターでは、矢印の向きに加速する（弱く打っても遠くまで届く）', () => {
        const def = lane({ boosters: [{ path: 'M40 0 H60 V40 H40 Z', dx: 1, dy: 0 }] });
        const boosted = shoot(def, [36, 20], { angle: 0, power: 0.15 });
        const plain = shoot(lane(), [36, 20], { angle: 0, power: 0.15 });
        expect(boosted.x).toBeGreaterThan(plain.x + 100);
        expect(boosted.hits.some(h => h[1] === 'boost')).toBe(true);
    });

    it('風車：羽根と中心に当たると、はじかれる。羽根の向きは時計（刻み）で決まる', () => {
        const mill = { cx: 100, cy: 20, arms: 2, length: 15, omega: 1.3, phase: 0 };
        const def = lane({ mills: [mill], cup: [900, 20] });
        // 中心に向けて打つ：はじかれて、中心より先へは進めない
        const r = shoot(def, [60, 20], { angle: 0, power: 0.6 });
        expect(r.hits.some(h => h[1] === 'mill')).toBe(true);
        expect(r.x).toBeLessThan(100);
        // 同じ打ち方でも、風車の時計が違えば（羽根の向きが違えば）結果が変わりうる。同じ時計なら同じ
        const a = shoot(def, [60, 12], { angle: 0, power: 0.6 }, 0);
        const b = shoot(def, [60, 12], { angle: 0, power: 0.6 }, 0);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(a.clock).toBe(a.ticks);
        const c = shoot(def, [60, 12], { angle: 0, power: 0.6 }, 150);
        expect(c.clock).toBe(150 + c.ticks);
    });
});

describe('9ホールのコース', () => {
    it('9ホールで、パーは 2〜4', () => {
        expect(HOLES.length).toBe(9);
        for (const h of HOLES) expect(h.par).toBeGreaterThanOrEqual(2) && expect(h.par).toBeLessThanOrEqual(4);
    });

    it('ティーとカップはコースの中で、水の中ではなく、道すじはティーからカップへ続く', () => {
        for (const def of HOLES) {
            const hole = compileHole(def);
            expect(insideCourse(hole, def.tee[0], def.tee[1]), `${def.name} のティー`).toBe(true);
            expect(insideCourse(hole, def.cup[0], def.cup[1]), `${def.name} のカップ`).toBe(true);
            for (const z of hole.water) {
                expect(pointInPolygon(def.tee[0], def.tee[1], z.poly)).toBe(false);
                expect(pointInPolygon(def.cup[0], def.cup[1], z.poly)).toBe(false);
            }
            expect(def.route[0]).toEqual(def.tee);
            expect(def.route.at(-1)).toEqual(def.cup);
            for (const [x, y] of def.route) expect(insideCourse(hole, x, y), `${def.name} の道すじ ${x},${y}`).toBe(true);
        }
    });
});
