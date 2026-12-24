import { test, expect } from 'vitest';
import { LEVELS, W, H, LIFE_BONUS, createGame, step, applyCommand, replay, restore, delta, distance, DIRS } from '../public/js/game.js';

// いちばん近い岩を向いて撃ちつづける打ち手
function play(level, seed, frames = 60 * 60 * 10) {
    const state = createGame({ level, seed });
    while (state.phase === 'play' && state.frame < frames) {
        const rock = state.rocks.reduce((a, b) => (!a || distance(state.ship, b) < distance(state.ship, a) ? b : a), null);
        if (rock && state.frame % 6 === 0) {
            const angle = Math.atan2(delta(state.ship.y, rock.y, H), delta(state.ship.x, rock.x, W));
            applyCommand(state, { type: 'input', dir: (Math.round(angle / (Math.PI * 2) * DIRS) + DIRS) % DIRS, power: 1, fire: true });
        }
        step(state);
    }
    return state;
}

test('どの難しさも終わりまで進み、記録から再現できる', () => {
    for (const level of LEVELS) {
        const state = play(level, 11);
        expect(state.phase).toBe('over');
        expect(replay(state, state.log, state.frame)).toEqual(state);
    }
});

test('端は反対側につながる', () => {
    expect(distance({ x: 5, y: 5 }, { x: W - 5, y: H - 5 })).toBeCloseTo(Math.hypot(10, 10));
    const state = createGame();
    step(state);
    state.rocks = [{ size: 3, x: 1, y: 200, vx: -3, vy: 0, shape: [1, 1, 1] }];
    step(state);
    expect(state.rocks[0].x).toBeCloseTo(W - 2);
});

test('おかしな操作は断り、途中の保存を読み直せる', () => {
    const state = createGame({ seed: 4 });
    expect(applyCommand(state, { type: 'input', dir: DIRS, power: 0, fire: false })).toBe(false);
    expect(applyCommand(state, { type: 'input', dir: 3, power: 2, fire: true })).toBe(true);
    for (let i = 0; i < 100; i++) step(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play', level: 'easy' })).toBeNull();
});

test('全波を抜けると、残りの命が点になる', () => {
    const state = createGame({ level: 'normal', seed: 1 });
    Object.assign(state, {
        wave: 6, wait: 0, score: 100,
        rocks: [{ size: 1, x: 60, y: 60, vx: 0, vy: 0, shape: Array(9).fill(1) }],
        bullets: [{ x: 60, y: 60, vx: 0, vy: 0, life: 10 }]
    });
    step(state);
    expect(state.cleared).toBe(true);
    expect(state.score).toBe(100 + 100 + state.lives * LIFE_BONUS);
});
