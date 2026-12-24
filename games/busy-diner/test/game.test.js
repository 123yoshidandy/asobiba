import { test, expect } from 'vitest';
import { LEVELS, DURATION, createGame, step, applyCommand, replay, restore, outcomeOf } from '../public/js/game.js';
import { normalizeStats, recordGame } from '../public/js/stats.js';

// 注文を全部覚えていて、20刻みに1回だけ押す打ち手
function play(level, seed) {
    const state = createGame({ level, seed });
    while (state.phase === 'play') {
        step(state);
        if (state.frame % 20) continue;
        const seat = state.seats.findIndex(s => s?.mood === 'wait');
        if (seat < 0) continue;
        const { order } = state.seats[seat];
        applyCommand(state, state.tray.length < order.length ? { type: 'add', dish: order[state.tray.length] } : { type: 'serve', seat });
    }
    return state;
}

test('どの難しさも 3 分で終わり、目標に届き、記録から再現できる', () => {
    for (const level of LEVELS) {
        const state = play(level, 7);
        expect(state.frame).toBe(DURATION);
        expect(outcomeOf(state).won).toBe(true);
        expect(replay(state, state.log, state.frame)).toEqual(state);
    }
});

test('順番が違うと減点。お盆が空なら聞き直す', () => {
    const state = createGame();
    state.seats[0] = { order: ['rice', 'soup'], show: 0, left: 1000, asked: false, face: 0, leave: 0, mood: 'wait' };
    state.score = 100;
    expect(applyCommand(state, { type: 'serve', seat: 0 })).toBe(true);
    expect([state.seats[0].asked, state.seats[0].show > 0]).toEqual([true, true]);
    expect(applyCommand(state, { type: 'serve', seat: 0 })).toBe(false);
    applyCommand(state, { type: 'add', dish: 'soup' });
    applyCommand(state, { type: 'add', dish: 'rice' });
    expect(applyCommand(state, { type: 'serve', seat: 0 })).toBe(true);
    expect([state.score, state.wrong, state.tray.length]).toEqual([70, 1, 0]);
    expect(applyCommand(state, { type: 'add', dish: 'tea' })).toBe(false);
    expect(applyCommand(state, { type: 'serve', seat: 9 })).toBe(false);
});

test('途中の保存を読み直せる。壊れた保存は読まない', () => {
    const state = createGame({ seed: 3 });
    for (let i = 0; i < 900; i++) step(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play' })).toBeNull();
    const stats = normalizeStats(null);
    expect(recordGame(stats, 'normal', { score: 90, won: true }).best).toBe(true);
});
