import { describe, it, expect } from 'vitest';
import * as R from '../public/js/game.js';
import { sin, cos, TURN } from '../public/js/trig.js';
import adapter from '../public/js/race-adapter.js';

// 自分の車も CPU の運転で走らせる
function autopilot(state, level = 'normal') {
    while (state.phase === 'play') {
        const plan = R.drive(state, state.cars[0], level);
        R.applyCommand(state, { type: 'drive', steer: plan.steer, brake: plan.brake });
        R.step(state);
    }
    return state;
}

describe('レース', () => {
    it('向きの表は、三角関数と同じ値', () => {
        for (let a = -TURN; a < TURN * 2; a += 17) {
            expect(sin(a)).toBeCloseTo(Math.sin(a / TURN * Math.PI * 2), 8);
            expect(cos(a)).toBeCloseTo(Math.cos(a / TURN * Math.PI * 2), 8);
        }
    });

    it.each(R.COURSE_IDS)('どのコースも、道から外れずに走り切れて、記録から同じになる（%s）', (course) => {
        const state = autopilot(R.createGame({ course, level: 'strong', seed: 5 }));
        expect(state.cars[0].finish).toBeGreaterThan(0);
        expect(R.replay({ course, level: 'strong', seed: 5 }, state.log, state.frame)).toEqual(state);
    });

    it('何も押さなくても、時間で必ず終わる', () => {
        const state = R.createGame({ seed: 3 });
        while (state.phase === 'play') R.step(state);
        expect(state.frame).toBeLessThanOrEqual(R.MAX_FRAMES);
        expect(state.cars.slice(1).every(car => car.finish > 0)).toBe(true);
    });

    it('CPU は、つよいほど速い', () => {
        const time = (level) => autopilot(R.createGame({ course: 'hill', seed: 2, rivals: 0 }), level).cars[0].finish;
        expect(time('strong')).toBeLessThan(time('normal'));
        expect(time('normal')).toBeLessThan(time('easy'));
    });

    it('途中の保存から、同じように続く', () => {
        const state = R.createGame({ seed: 8 });
        R.applyCommand(state, { type: 'drive', steer: 1, brake: false });
        for (let i = 0; i < 200; i++) R.step(state);
        const restored = R.restore(JSON.parse(JSON.stringify(state)));
        for (let i = 0; i < 200; i++) {
            R.step(state);
            R.step(restored);
        }
        expect(restored).toEqual(state);
        expect(R.restore({ version: 1 })).toBe(null);
    });

    it('オンラインの記録は、再生すると同じ結果になる', () => {
        const settings = adapter.settings.defaults();
        const game = adapter.create({ settings });
        for (let i = 0; i < 40; i++) adapter.cpu.step(game, { level: 'normal' });
        const again = adapter.replay({ settings, log: adapter.logOf(game) });
        expect(adapter.measure(again)).toEqual(adapter.measure(game));
    });
});
