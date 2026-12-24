import { describe, it, expect } from 'vitest';
import { W, H, createGame, step } from '../public/js/game.js';

describe('岩くだき宇宙船の得点と終わり', () => {
    const rock = (size, x, y) => ({ size, x, y, vx: 0.1, vy: 0, shape: Array(9).fill(1) });
    const shot = (x, y) => ({ x, y, vx: 0, vy: 0, life: 10 });

    it('大20点・中50点・小100点。大と中は2つに割れ、小は消える', () => {
        for (const [size, score, rest] of [[3, 20, 2], [2, 50, 2], [1, 100, 0]]) {
            const state = createGame();
            Object.assign(state, { wave: 1, rocks: [rock(size, 60, 60)], bullets: [shot(60, 60)] });
            step(state);
            expect([state.score, state.rocks.length]).toEqual([score, rest]);
        }
    });

    const crash = (lives) => {
        const state = createGame();
        Object.assign(state, { wave: 6, lives, rocks: [rock(1, W / 2, H / 2)] });
        state.ship.safe = 0;
        step(state);
        return state;
    };

    it('ぶつかると命が減り、まん中から出直して、しばらく当たらない', () => {
        const state = createGame();
        Object.assign(state, { wave: 1, rocks: [rock(1, 50, 50), rock(1, 300, 300)] });
        Object.assign(state.ship, { x: 50, y: 50, safe: 0 });
        step(state);
        expect([state.lives, state.ship.x, state.ship.y, state.phase]).toEqual([2, W / 2, H / 2, 'play']);
        expect(state.ship.safe).toBeGreaterThan(0);
    });

    it('最後の岩と相打ちで命がなくなると、成功にならない', () => {
        const state = crash(1);
        expect([state.rocks.length, state.phase, state.cleared]).toEqual([0, 'over', false]);
    });

    it('波が進むと、大きい岩が増える', () => {
        const counts = [];
        for (const wave of [0, 1, 2, 3, 4, 5]) {
            const state = createGame({ level: 'normal' });
            state.wave = wave;
            step(state);
            counts.push(state.rocks.length);
        }
        expect(counts).toEqual([3, 3, 4, 4, 5, 5]);
    });
});
