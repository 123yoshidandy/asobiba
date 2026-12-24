import { describe, test, expect } from 'vitest';
import { STAGES, LEVELS, createGame, step, applyCommand, replay, restore, outcomeOf, track } from '../public/js/game.js';
import { normalizeStats, recordGame, unlocked } from '../public/js/stats.js';
import { play } from './bot.js';

test('面は12以上あり、駅はどれもどこかの入口から行ける', () => {
    expect(STAGES.length).toBeGreaterThanOrEqual(12);
    STAGES.forEach((stage, i) => {
        const map = track(i);
        expect(new Set(map.routes.map(r => r.station))).toEqual(new Set(stage.stations));
        for (const node of map.switches) expect(map.out[node]).toHaveLength(2);
    });
});

test('どの面・難しさも、間に合うように切り替えれば、まちがいなく最後まで行ける', () => {
    for (const level of LEVELS) {
        STAGES.forEach((stage, i) => {
            const state = play({ level, stage: i, seed: 11 });
            expect([level, i, state.phase, state.wrong, state.crashed, state.correct]).toEqual([level, i, 'over', 0, 0, stage.count]);
            expect(outcomeOf(state).stars).toBe(3);
        });
    }
});

describe('記録からの再現', () => {
    test('同じ seed と操作で、同じ局面になる', () => {
        const state = play({ level: 'normal', stage: 6, seed: 3, delay: [0.2, 1.4], miss: 0.2 });
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });
});

test('何もしなければ残りが減る。知らない操作は断る', () => {
    const state = createGame({ stage: 3, seed: 2 });
    expect(applyCommand(state, { type: 'switch', node: 'e' })).toBe(false);
    while (state.phase === 'play') step(state);
    expect(state.wrong + state.crashed).toBeGreaterThan(0);
});

test('途中の保存を読み直せる。壊れた保存は読まない', () => {
    const state = createGame({ stage: 4, seed: 3 });
    for (let i = 0; i < 600; i++) step(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play', level: 'normal', stage: 0 })).toBeNull();
});

test('クリアすると次の面が遊べる', () => {
    const stats = normalizeStats(null);
    expect(unlocked(stats)).toBe(0);
    expect(recordGame(stats, 'easy', 0, { score: 700, stars: 2 }).best).toBe(true);
    expect(unlocked(stats)).toBe(1);
});
