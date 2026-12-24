import { describe, test, expect } from 'vitest';
import { LEVELS, CASTS, createGame, step, applyCommand, replay, restore } from '../public/js/game.js';
import { FISH, SPOTS } from '../public/js/fish.js';
import { fishSvg } from '../public/js/fish-art.js';
import { normalizeStats, recordCatch } from '../public/js/stats.js';
import { play } from './bot.js';

test('魚は15種類以上で、どの場所にもいて、絵が描ける', () => {
    expect(FISH.length).toBeGreaterThanOrEqual(15);
    expect(new Set(FISH.map(f => f.id)).size).toBe(FISH.length);
    SPOTS.forEach((_, i) => expect(FISH.some(f => f.spots[i])).toBe(true));
    for (const fish of FISH) expect(fishSvg(fish)).not.toMatch(/NaN|undefined/);
});

test('どの難しさも、決まった投げる数で終わる', () => {
    for (const level of LEVELS) {
        const state = play({ level, seed: 5 });
        expect([state.phase, state.casts]).toEqual(['over', CASTS]);
        expect(state.score).toBe(state.catches.reduce((sum, c) => sum + c.points, 0));
    }
});

describe('記録からの再現', () => {
    test('同じ seed と操作で、同じ局面になる', () => {
        const state = play({ level: 'normal', seed: 9 });
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });
});

function toFight(state) {
    applyCommand(state, { type: 'cast', spot: 4 });
    while (state.step === 'wait') step(state);
    applyCommand(state, { type: 'hook' });
}

test('巻き続けると切れるか釣れる。ゆるめ続けると逃げる', () => {
    const loose = createGame({ seed: 2 });
    toFight(loose);
    applyCommand(loose, { type: 'hold', mode: 'loose' });
    while (loose.step === 'fight') step(loose);
    expect(['away', 'out']).toContain(loose.result.kind);
    const reel = createGame({ level: 'strong', seed: 2 });
    toFight(reel);
    applyCommand(reel, { type: 'hold', mode: 'reel' });
    while (reel.step === 'fight') step(reel);
    expect(['snap', 'catch']).toContain(reel.result.kind);
});

test('途中の保存を読み直せる。図鑑は大きさの最高を残す', () => {
    const state = createGame({ seed: 3 });
    toFight(state);
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(restore({ version: 1, phase: 'play' })).toBeNull();
    const stats = normalizeStats(null);
    expect(recordCatch(stats, { id: 'funa', size: 20 })).toBe(true);
    expect(recordCatch(stats, { id: 'funa', size: 18 })).toBe(false);
    expect(normalizeStats(stats).book.funa).toEqual({ count: 2, max: 20 });
});
