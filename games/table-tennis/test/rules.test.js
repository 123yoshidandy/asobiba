import { describe, it, expect } from 'vitest';
import { createGame, step, serverOf, arrivalOf, RULES } from '../public/js/game.js';

describe('卓球の得点と終わり', () => {
    const ball = (hitter, extra) => ({ hitter, t: 0, x0: 0, x1: 0, depth: 0.5, spin: 0, side: 0, tb: 30, t2: 20, fault: null, ...extra });
    // seat が、相手のネットで1点取るところ
    const score = (points, seat) => {
        const state = createGame();
        Object.assign(state, { points: [...points], sub: 'rally', flight: ball(1 - seat, { t: 29, fault: 'net' }) });
        step(state);
        return state;
    };

    it('7点を2点差で取ると勝ち。1点差では続き、11点で打ち切る', () => {
        expect(score([6, 3], 0).phase).toBe('over');
        expect(score([6, 6], 0).phase).toBe('play');
        expect(score([7, 6], 0).phase).toBe('over');
        expect(score([10, 10], 1).phase).toBe('over');
    });

    it('打てる間合いを過ぎると、打った側の点', () => {
        const state = createGame();
        const flight = ball(1);
        flight.t = arrivalOf(flight) + RULES.normal.window;
        Object.assign(state, { sub: 'rally', flight });
        step(state);
        expect([state.points, state.last]).toEqual([[0, 1], { seat: 1, reason: 'miss' }]);
    });

    it('サーブは2本ずつで交代する', () => {
        const server = (total) => serverOf({ server: 0, points: [total, 0] });
        expect([0, 1, 2, 3, 4].map(server)).toEqual([0, 0, 1, 1, 0]);
    });
});
