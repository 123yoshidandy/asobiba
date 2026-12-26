import { describe, it, expect } from 'vitest';
import { createGame, step, opposite, SEATS, TIME_LIMIT } from '../public/js/game.js';
import { decide } from '../public/js/cpu-player.js';

const allCpu = (level, seed) => createGame({ seed, mode: 'timed', level, players: Array.from({ length: SEATS }, () => ({ isCPU: true, level })) });

describe('CPU', () => {
    for (const level of ['easy', 'normal', 'strong']) {
        it(`${level}：真後ろでない向きを必ず返し、3分勝負が終わる`, () => {
            const state = allCpu(level, 12);
            while (state.phase === 'play') {
                if (state.frame % 400 === 0) {
                    const copy = structuredClone(state);
                    for (const p of copy.players.filter(q => q.alive)) {
                        const dir = decide(copy, p.seat);
                        expect([1, 2, 3, 4]).toContain(dir);
                        expect(dir).not.toBe(opposite(p.dir));
                    }
                }
                step(state);
            }
            expect(state.frame).toBeLessThanOrEqual(TIME_LIMIT);
        });
    }

    it('周りを自分の線と壁で塞がれても、向きを返す', () => {
        const state = allCpu('strong', 3);
        const p = state.players[0];
        state.trail.fill(1);
        expect([1, 2, 3, 4]).toContain(decide(state, p.seat));
    });
});
