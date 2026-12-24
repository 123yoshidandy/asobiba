import { describe, test, expect } from 'vitest';
import { LEVELS, PANEL_COUNTS, RULES, createGame, step, applyCommand, replay, restore, expectedOrder, moving, goalOf } from '../public/js/game.js';
import { planCpu } from '../public/js/cpu-player.js';
import { normalizeStats, recordGame, keyOf } from '../public/js/stats.js';
import { play } from './bot.js';

test('覚え違いがなければ、どの遊び方も目標まで行ける', () => {
    for (const level of LEVELS) {
        for (const panels of PANEL_COUNTS) {
            for (const reverse of [false, true]) {
                const state = play({ level, panels, reverse, seed: 3 });
                expect([state.phase, state.won, state.score]).toEqual(['over', true, goalOf({ level, reverse })]);
            }
        }
    }
});

test('CPU との勝負は、必ず終わる', () => {
    for (let seed = 1; seed <= 20; seed++) expect(play({ vs: true, level: 'normal', seed, span: 9, botSeed: seed }).phase).toBe('over');
});

describe('記録からの再現', () => {
    test('同じ seed と操作で、同じ局面になる', () => {
        for (const vs of [false, true]) {
            const state = play({ vs, level: 'easy', seed: 8, span: 7 });
            const again = replay(state, state.log);
            const facts = (s) => [s.phase, s.won, s.seq, s.lives, s.cpuLives, s.score, s.log.length];
            expect(facts(again)).toEqual(facts(state));
        }
    });
});

test('お手本の間は押せない。まちがえると残りがへる。入力を待つ間は刻みが進まない', () => {
    const state = createGame({ reverse: true, seed: 2 });
    expect(applyCommand(state, { type: 'tap', panel: 0 })).toBe(false);
    while (state.step !== 'input') step(state);
    while (state.flash) step(state);
    const { frame } = state;
    step(state);
    expect([state.frame, moving(state)]).toEqual([frame, false]);
    applyCommand(state, { type: 'tap', panel: (expectedOrder(state)[0] + 1) % state.panels });
    expect([state.lives, state.step]).toEqual([RULES.normal.lives - 1, 'miss']);
});

test('CPU の手は seed で決まり、はじめの3つは間違えない', () => {
    const info = { seed: 5, turns: 2, level: 'easy', panels: 4 };
    expect(planCpu(info, [0, 1, 2])).toEqual(planCpu(info, [0, 1, 2]));
    expect(planCpu(info, [0, 1, 2]).miss).toBe(false);
});

test('途中の保存を読み直せる。壊れた保存は読まない', () => {
    const state = createGame({ panels: 6, seed: 3 });
    for (let i = 0; i < 100; i++) step(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play' })).toBeNull();
    const stats = normalizeStats(null);
    expect(recordGame(stats, keyOf(state), { score: 5, won: false }).best).toBe(true);
});
