import { test, expect } from 'vitest';
import { LEVELS, createGame, step, applyCommand, replay, restore, computeShot, strokeFrom } from '../public/js/game.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

test('はじく向きと速さで打ち方が決まる', () => {
    expect(strokeFrom(0, -5, 100)).toBeNull();
    expect(strokeFrom(120, 5, 100)).toBeNull();
    expect(strokeFrom(0, -100, 80)).toMatchObject({ aim: 0, cut: false });
    expect(strokeFrom(60, 100, 80)).toMatchObject({ cut: true });
});

test('下回転を弱く返すとネット、前回転を強く返すとアウト', () => {
    expect(computeShot({ aim: 0, power: 0, cut: true }, { spinIn: -1 }).fault).toBe('net');
    expect(computeShot({ aim: 0, power: 100, cut: false }, { spinIn: 1 }).fault).toBe('out');
    expect(computeShot({ aim: 0, power: 50, cut: false }, {}).fault).toBeNull();
});

test('どの強さ同士でも試合が終わり、つよいはふつうに勝ち越す', () => {
    for (const level of LEVELS) expect(playMatch(level, level, 3).phase).toBe('over');
    expect(runMatches(20, 'strong', 'normal').wins[0]).toBeGreaterThan(12);
});

test('記録から再現でき、途中の保存を読み直せる', () => {
    const state = createGame({ level: 'easy', seed: 5 });
    while (state.phase === 'play' && state.frame < 4000) {
        if (state.frame % 40 === 0) applyCommand(state, { type: 'swing', x: 0, aim: 10, power: 30, cut: false });
        step(state);
    }
    expect(replay(state, state.log, state.frame)).toEqual(state);
    const middle = createGame({ seed: 6 });
    for (let i = 0; i < 100; i++) step(middle);
    expect(restore(JSON.parse(JSON.stringify(middle)))).toEqual(middle);
    expect(restore({ version: 1, phase: 'play', level: 'easy' })).toBeNull();
});
