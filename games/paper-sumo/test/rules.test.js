import { describe, it, expect } from 'vitest';
import { FPS, RING, CENTER, createGame, step } from '../public/js/game.js';

describe('紙ずもうの勝ち負け', () => {
    // 2人の取組が始まったところ
    const fight = () => Object.assign(createGame({ mode: 'two' }), { sub: 'fight' });

    it('土俵の外に出た方の負け。2番勝つと終わる', () => {
        const state = fight();
        state.w[1].y = CENTER.y - RING - 5;
        step(state);
        expect([state.wins, state.phase, state.last]).toEqual([[1, 0], 'play', { winner: 0, reason: 'out' }]);
        Object.assign(state, { sub: 'fight' });
        state.w[1].y = CENTER.y - RING - 5;
        step(state);
        expect([state.wins, state.phase]).toEqual([[2, 0], 'over']);
    });

    it('同時は取り直しで、力士と土俵が元に戻る', () => {
        const state = fight();
        state.ring = 100;
        state.w[0].down = true;
        state.w[1].down = true;
        step(state);
        expect([state.wins, state.last]).toEqual([[0, 0], { winner: null, reason: 'both' }]);
        for (let i = 0; i < 100; i++) step(state);
        expect([state.sub, state.bout, state.ring, state.w[0].down]).toEqual(['ready', 2, RING, false]);
    });

    it('20秒を過ぎると、土俵が狭くなる', () => {
        const state = fight();
        for (let i = 0; i < 20 * FPS; i++) step(state);
        expect(state.ring).toBe(RING);
        step(state);
        expect(state.ring).toBeLessThan(RING);
    });
});
