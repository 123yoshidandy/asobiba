import { test, expect } from 'vitest';
import { LEVELS, DURATION, createGame, step, applyCommand, replay, restore, outcomeOf } from '../public/js/game.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

// 出ているもぐらを、8刻みごとにたたく打ち手
function play(level, seed) {
    const state = createGame({ level, seed });
    while (state.phase === 'play') {
        step(state);
        if (state.frame % 8) continue;
        const hole = state.holes.findIndex(h => h && !h.hit && h.type !== 'chick');
        if (hole >= 0) applyCommand(state, { type: 'hit', hole });
    }
    return state;
}

test('どの難しさも 45 秒で終わり、記録から再現できる', () => {
    for (const level of LEVELS) {
        const state = play(level, 7);
        expect(state.frame).toBe(DURATION);
        expect(outcomeOf(state).score).toBeGreaterThan(0);
        expect(replay(state, state.log, state.frame)).toEqual(state);
    }
});

test('ひよこは減点、空の穴は連続が切れてしばらく押せない', () => {
    const state = createGame();
    state.score = 100;
    state.combo = 3;
    state.holes[0] = { type: 'chick', left: 30, hit: false };
    expect(applyCommand(state, { type: 'hit', hole: 0 })).toBe(true);
    expect([state.score, state.combo]).toEqual([70, 0]);
    expect(applyCommand(state, { type: 'hit', hole: 1 })).toBe(true);
    expect(applyCommand(state, { type: 'hit', hole: 1 })).toBe(false);
    expect(applyCommand(state, { type: 'hit', hole: 9 })).toBe(false);
});

test('途中の保存を読み直せる。壊れた保存は読まない', () => {
    const state = createGame({ seed: 3 });
    for (let i = 0; i < 300; i++) step(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play' })).toBeNull();
    const stats = normalizeStats(null);
    expect(recordGame(stats, 'normal', { score: 90, won: true }).best).toBe(true);
    expect(stats.normal).toEqual({ played: 1, wins: 1, best: 90 });
});
