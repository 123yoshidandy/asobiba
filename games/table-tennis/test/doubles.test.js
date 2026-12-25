import { describe, it, expect } from 'vitest';
import { createGame, step, applyCommand, replay, restore, turnSeat, arrivalOf, endX } from '../public/js/game.js';
import { cpuPlan } from '../public/js/cpu-player.js';
import { normalizeStats } from '../public/js/stats.js';

// 席0を「ふつう」の考えで打たせて、終わりまで進める
function playMatch(level, seed) {
    const state = createGame({ level, seed, doubles: true });
    let key = null;
    let plan = null;
    while (state.phase === 'play' && state.frame < 60000) {
        const f = state.flight;
        if (state.sub !== 'point' && turnSeat(state) === 0) {
            const now = f ?? String(state.points);
            if (key !== now) {
                key = now;
                plan = cpuPlan({ ...state, cpuRng: seed + state.frame }, 'normal', 0);
            }
            const x = f ? Math.round(Math.max(-1, Math.min(1, endX(f))) * 100) : 45;
            applyCommand(state, { type: 'move', x });
            const hit = f ? !plan.miss && f.t === arrivalOf(f) + plan.offset : state.wait === 0;
            if (hit) applyCommand(state, { type: 'swing', x, ...plan.stroke });
        }
        step(state);
    }
    return state;
}

describe('卓球のダブルス', () => {
    it('打つ順は、サーブした人・受ける人・相棒の順。サーブは2本ごとに受ける人へ移る', () => {
        const state = createGame({ seed: 2, doubles: true });
        const order = (total) => {
            state.points = [total, 0];
            return [0, 1, 2, 3].map(hits => turnSeat({ ...state, hits }));
        };
        expect(order(0)).toEqual([0, 1, 2, 3]);
        expect(order(2)).toEqual([1, 2, 3, 0]);
        expect(order(4)).toEqual([2, 3, 0, 1]);
        expect(order(6)).toEqual([3, 0, 1, 2]);
    });

    it('順番でない人は打てない。サーブは斜めの右半分へ出る', () => {
        const state = createGame({ seed: 2, doubles: true });
        for (let i = 0; i < 60; i++) step(state);
        const swing = { type: 'swing', x: 0, aim: 100, power: 40, cut: false };
        expect(applyCommand(state, swing)).toBe(true);
        expect(state.flight.x1).toBeLessThan(0);
        expect(turnSeat(state)).toBe(1);
        expect(applyCommand({ ...state, cool: 0 }, swing)).toBe(false);
    });

    it('どの強さでも終わり、記録から再現でき、途中の保存を読み直せる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const state = playMatch(level, 3);
            expect(state.phase).toBe('over');
            expect(replay(state, state.log, state.frame)).toEqual(state);
        }
        const middle = createGame({ seed: 6, doubles: true });
        for (let i = 0; i < 200; i++) step(middle);
        expect(restore(JSON.parse(JSON.stringify(middle)))).toEqual(middle);
    });

    it('記録はシングルスと分ける。前の記録はそのまま読める', () => {
        const stats = normalizeStats({ normal: { played: 2, wins: 1, best: 7 } });
        expect(stats.normal).toEqual({ played: 2, wins: 1, best: 7 });
        expect(stats['doubles-normal']).toEqual({ played: 0, wins: 0, best: 0 });
    });
});
