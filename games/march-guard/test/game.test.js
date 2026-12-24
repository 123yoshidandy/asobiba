import { test, expect } from 'vitest';
import { LEVELS, LIFE_BONUS, createGame, step, applyCommand, replay, restore, paceOf } from '../public/js/game.js';

// いちばん下の敵の下へ動いて撃ちつづける打ち手
function play(level, seed, frames = 60 * 600) {
    const state = createGame({ level, seed });
    while (state.phase === 'play' && state.frame < frames) {
        if (state.frame % 6 === 0) {
            const low = state.enemies.reduce((a, e) => (!a || e.y > a.y ? e : a), null);
            applyCommand(state, { type: 'input', x: Math.max(0, Math.min(360, Math.round(low?.x ?? 180))), fire: true });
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

test('敵が減るほど速く歩く', () => {
    const state = createGame();
    const full = paceOf(state);
    state.enemies = state.enemies.slice(0, 2);
    expect(paceOf(state)).toBeLessThan(full);
});

test('おかしな操作は断り、途中の保存を読み直せる', () => {
    const state = createGame({ seed: 4 });
    expect(applyCommand(state, { type: 'input', x: -1, fire: true })).toBe(false);
    expect(applyCommand(state, { type: 'input', x: 100, fire: true })).toBe(true);
    for (let i = 0; i < 100; i++) step(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play', level: 'easy' })).toBeNull();
});

test('全部の隊列を倒すと、残りの命が点になる', () => {
    const state = createGame({ level: 'normal', seed: 1 });
    Object.assign(state, { wave: 3, enemies: [], score: 100 });
    step(state);
    expect(state.cleared).toBe(true);
    expect(state.score).toBe(100 + state.lives * LIFE_BONUS);
});
