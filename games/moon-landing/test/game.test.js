import { describe, test, expect } from 'vitest';
import { LEVELS, STAGES, touchdownRows, createGame, step, applyCommand, replay, restore, padY, groundAt } from '../public/js/game.js';
import { unlocked, normalizeStats, recordGame } from '../public/js/stats.js';
import { fly } from '../scripts/autopilot.mjs';

test('どの面も、着陸する場所は平ら', () => {
    expect(STAGES.length).toBeGreaterThanOrEqual(12);
    STAGES.forEach((s, i) => {
        const [left, right] = s.pad;
        for (let x = left; x <= right; x++) expect(groundAt(i, x)).toBeCloseTo(padY(i));
    });
});

test('どの面もどの難しさでも、自動の操縦で降りられる', () => {
    for (const level of LEVELS) STAGES.forEach((_, i) => expect(fly(level, i, { every: 1 }).landed, `${level} ${i + 1}`).toBe(true));
});

test('何もしなければ止まったまま。噴射せずに落ちると墜落する', () => {
    const state = createGame({ seed: 2 });
    step(state);
    expect(state.frame).toBe(0);
    applyCommand(state, { type: 'input', bits: 1 });
    while (state.phase === 'play') step(state);
    expect(state.landed).toBe(false);
});

test('降りた面の次の面が開く', () => {
    const stats = normalizeStats(null);
    expect(unlocked(stats, 14)).toBe(1);
    recordGame(stats, 'easy', { stage: 0, score: 40, won: true });
    expect(unlocked(stats, 14)).toBe(2);
});

describe('記録からの再現', () => {
    test('同じ記録から同じ局面になる', () => {
        const state = fly('normal', 3, { seed: 5, every: 6, delay: 5 });
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });

    test('途中の保存を読み直せる', () => {
        const state = fly('easy', 0, { seed: 6, limit: 100 });
        expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
        expect(restore({ version: 1, phase: 'play', level: 'easy', stage: 0 })).toBeNull();
    });
});

test('結果に、降りた瞬間の速さと傾きを出す。超えた値は許される値と同じに見せない', () => {
    expect(touchdownRows({ level: 'normal', vy: 24.3, vx: -5, a: 0 })).toEqual([
        ['下の速さ', '25（24まで）'], ['横の速さ', '5（13まで）'], ['傾き', '0°（12°まで）']
    ]);
});
