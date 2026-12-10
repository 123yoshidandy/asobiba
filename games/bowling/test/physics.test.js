import { describe, it, expect } from 'vitest';
import {
    ALL_STANDING, LANE_W, LANE_L, GUTTER_X, PIT_Y, PIN_COUNT, STAND, LYING, GONE, ABSENT, DT, MAX_STEPS,
    createSim, simulateThrow, recordThrow, normalizeParams, solveAngle, ballPath, countOf, maskOf, listOf, downMask
} from '../public/js/physics.js';
import { createRandom } from '../public/js/random.js';

const POCKET = { x: 0.2, power: 0.62, hook: 0 };
const pocketParams = () => ({ ...POCKET, angle: solveAngle({ ...POCKET, target: 0.076 }) });

describe('投げ方の整え', () => {
    it('範囲に収め、細かさをそろえる（壊れた値でも投げない）', () => {
        expect(normalizeParams({ x: 9, angle: -9, power: 5, hook: 3 })).toEqual({ x: 0.45, angle: -0.07, power: 1, hook: 1 });
        expect(normalizeParams({ x: NaN, angle: undefined, power: -1, hook: 'a' })).toEqual({ x: 0, angle: 0, power: 0, hook: 0 });
        expect(normalizeParams({ x: 0.123456789 }).x).toBe(0.1235);
    });

    it('ピンの印（ビット）と一覧が行き来できる', () => {
        expect(countOf(ALL_STANDING)).toBe(PIN_COUNT);
        expect(maskOf(listOf(0b1010010101))).toBe(0b1010010101);
        expect(listOf(0)).toEqual(Array(PIN_COUNT).fill(false));
    });
});

describe('決定的', () => {
    it('同じ入力は、同じ結果（倒れたピン・ガター・刻みの数）になる', () => {
        const random = createRandom(3);
        for (let i = 0; i < 25; i++) {
            const input = {
                standing: ALL_STANDING,
                params: { x: (random() - 0.5) * 0.9, angle: (random() - 0.5) * 0.14, power: random(), hook: random() * 2 - 1 },
                noise: Math.floor(random() * 2 ** 32)
            };
            expect(simulateThrow(input)).toEqual(simulateThrow(input));
        }
    });

    it('動きを記録する投げ方と、記録しない投げ方で、結果が同じ', () => {
        const input = { standing: ALL_STANDING, params: pocketParams(), noise: 12345 };
        const plain = simulateThrow(input);
        const recorded = recordThrow(input);
        expect({ down: recorded.down, count: recorded.count, gutter: recorded.gutter, steps: recorded.steps }).toEqual(plain);
        expect(recorded.frames.length).toBeGreaterThan(plain.steps);
    });

    it('乱数の元（noise）が違えば、倒れ方が変わりうる（同じ投げ方でも、結果は何通りか）', () => {
        const counts = new Set();
        for (let k = 0; k < 40; k++) counts.add(simulateThrow({ standing: ALL_STANDING, params: pocketParams(), noise: 1000 + k * 977 }).down);
        expect(counts.size).toBeGreaterThan(1);
    });

    it('1 刻みずつ進めた結果と、まとめて進めた結果が同じ（描画の速さに依存しない）', () => {
        const input = { standing: ALL_STANDING, params: pocketParams(), noise: 777 };
        const sim = createSim(input);
        while (!sim.done) sim.step();
        const plain = simulateThrow(input);
        expect(downMask(sim)).toBe(plain.down);
        expect(sim.steps).toBe(plain.steps);
    });
});

describe('ボールの動き', () => {
    it('ひねりで、レーンの奥の半分が横へ曲がる（符号の向きに）', () => {
        const at = (hook) => ballPath({ params: { x: 0, angle: 0, power: 0.6, hook } }).x;
        expect(at(0)).toBeCloseTo(0, 6);
        expect(at(1)).toBeGreaterThan(0.2);
        expect(at(-1)).toBeLessThan(-0.2);
        expect(at(0.5)).toBeCloseTo(at(1) / 2, 1);
    });

    it('強く投げるほど、着くのが早い（刻みが少ない）', () => {
        const steps = (power) => simulateThrow({ standing: 0, params: { x: 0, angle: 0, power, hook: 0 }, noise: 1 }).steps;
        expect(steps(1)).toBeLessThan(steps(0));
    });

    it('レーンの縁を越えたらガターに落ち、ピンには当たらない', () => {
        const r = simulateThrow({ standing: ALL_STANDING, params: { x: 0.45, angle: 0.07, power: 0.6, hook: 0 }, noise: 5 });
        expect(r.gutter).toBe(true);
        expect(r.count).toBe(0);
        const left = simulateThrow({ standing: ALL_STANDING, params: { x: -0.45, angle: -0.07, power: 0.9, hook: 0 }, noise: 5 });
        expect(left.gutter).toBe(true);
        expect(left.count).toBe(0);
    });

    it('狙った場所に着く角度を求められる（ひねりがあっても）', () => {
        for (const hook of [0, 0.5, -0.5]) {
            const angle = solveAngle({ x: 0.1, hook, power: 0.7, target: 0.05 });
            expect(ballPath({ params: { x: 0.1, angle, power: 0.7, hook } }).x).toBeCloseTo(0.05, 2);
        }
    });

    it('どんな投げ方でも、ボールは壁を抜けず、レーンとガターとピットの中にいる', () => {
        const random = createRandom(11);
        for (let i = 0; i < 60; i++) {
            const params = { x: (random() * 2 - 1) * 0.6, angle: (random() * 2 - 1) * 0.09, power: random(), hook: random() * 2 - 1 };
            const { frames } = recordThrow({ standing: ALL_STANDING, params, noise: Math.floor(random() * 2 ** 32) });
            for (const f of frames) {
                expect(Math.abs(f[0]), `x=${f[0]}`).toBeLessThanOrEqual(GUTTER_X + 1e-9);
                expect(f[1]).toBeGreaterThanOrEqual(0);
                expect(f[1]).toBeLessThanOrEqual(PIT_Y + 0.2);
                expect(Number.isFinite(f[0]) && Number.isFinite(f[1])).toBe(true);
            }
        }
    });

    it('ガターに落ちたボールは、レーンの幅の外を進む', () => {
        const { frames } = recordThrow({ standing: ALL_STANDING, params: { x: 0.45, angle: 0.07, power: 0.6, hook: 0 }, noise: 5 });
        expect(Math.abs(frames.at(-1)[0])).toBeGreaterThan(LANE_W / 2);
    });
});

describe('ピンの動き', () => {
    it('ピンの数は増えない。倒れたピンは立ち直らず、倒れる本数は立っていた本数以下', () => {
        const random = createRandom(21);
        for (let i = 0; i < 40; i++) {
            const standing = (Math.floor(random() * 1023) + 1) & ALL_STANDING;
            const params = { x: (random() * 2 - 1) * 0.4, angle: (random() * 2 - 1) * 0.04, power: random(), hook: random() * 0.6 };
            const sim = createSim({ standing, params, noise: Math.floor(random() * 2 ** 32) });
            const initial = sim.pins.map(p => p.state);
            // はじめから倒れているピンは、いつまでも置かれない
            expect(initial.filter(s => s === ABSENT).length).toBe(PIN_COUNT - countOf(standing));
            let previousStanding = countOf(standing);
            while (sim.step()) {
                const onDeck = sim.pins.filter(p => p.state === STAND).length;
                expect(onDeck).toBeLessThanOrEqual(previousStanding);
                previousStanding = onDeck;
                sim.pins.forEach((p, k) => {
                    if (initial[k] === ABSENT) expect(p.state).toBe(ABSENT);
                    if (initial[k] !== ABSENT) expect([STAND, LYING, GONE]).toContain(p.state);
                });
            }
            const live = sim.pins.filter(p => p.state !== ABSENT).length;
            expect(live).toBe(countOf(standing));
            const result = simulateThrow({ standing, params, noise: 0 });
            expect(result.count).toBeLessThanOrEqual(countOf(standing));
            expect(result.down & ~standing).toBe(0);
        }
    });

    it('ピンは、どれも決まった範囲の中にいる（レーンの外に出たら流れたことになる）', () => {
        const { frames } = recordThrow({ standing: ALL_STANDING, params: pocketParams(), noise: 42 });
        for (const f of frames) {
            for (let k = 0; k < PIN_COUNT; k++) {
                const [x, y, state] = [f[3 + k * 4], f[4 + k * 4], f[5 + k * 4]];
                expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
                if (state === STAND || state === LYING) {
                    expect(y).toBeLessThanOrEqual(PIT_Y);
                    expect(Math.abs(x)).toBeLessThanOrEqual(LANE_W / 2 + 0.03);
                }
            }
        }
    });

    it('ポケットを狙うと、ほとんどのピンが倒れる。端を外すと少ない', () => {
        let pocket = 0;
        let strikes = 0;
        let wide = 0;
        const n = 40;
        for (let k = 0; k < n; k++) {
            const r = simulateThrow({ standing: ALL_STANDING, params: pocketParams(), noise: 500 + k * 131 });
            pocket += r.count;
            if (r.count === 10) strikes++;
            wide += simulateThrow({ standing: ALL_STANDING, params: { x: 0.45, angle: solveAngle({ x: 0.45, power: 0.62, target: 0.4 }), power: 0.62, hook: 0 }, noise: 500 + k * 131 }).count;
        }
        expect(pocket / n).toBeGreaterThan(8);
        expect(strikes).toBeGreaterThan(5);
        expect(wide / n).toBeLessThan(pocket / n);
    });

    it('立っているピンが 1 本のとき、その真ん中を通ると倒れる', () => {
        const standing = 1 << 4; // 5 番ピン（真ん中の列）
        const r = simulateThrow({ standing, params: { x: 0, angle: 0, power: 0.6, hook: 0 }, noise: 9 });
        expect(r.count).toBe(1);
    });

    it('1 投は、決まった刻みの数（MAX_STEPS）で必ず終わる', () => {
        const r = simulateThrow({ standing: ALL_STANDING, params: pocketParams(), noise: 1 });
        expect(r.steps).toBeLessThanOrEqual(MAX_STEPS);
        expect(DT).toBeCloseTo(1 / 120, 10);
        expect(LANE_L).toBeGreaterThan(18);
    });
});
