import { describe, expect, it } from 'vitest';
import { emptyStats, normalizeStats, recordGame, unlockedLevels } from '../public/js/stats.js';

describe('記録', () => {
    it('壊れた値でも、決まった形にする', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats({ played: -1, cleared: [2, 2, 999], levelBest: { 2: 50, x: 1 } })).toEqual({ played: 0, cleared: [2], endlessBest: 0, levelBest: { 2: 50 } });
    });

    it('面を消すと、次の面が選べる', () => {
        const stats = emptyStats();
        expect(unlockedLevels(stats)).toBe(1);
        recordGame(stats, { mode: 'level', level: 1, over: 'win', score: 300 });
        expect(unlockedLevels(stats)).toBe(2);
        expect(stats.levelBest[1]).toBe(300);
    });

    it('終わりなしは最高の点を残し、負けた面は残さない', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { mode: 'endless', over: 'lose', score: 500 }).best).toBe(true);
        expect(recordGame(stats, { mode: 'endless', over: 'lose', score: 400 }).best).toBe(false);
        recordGame(stats, { mode: 'level', level: 3, over: 'lose', score: 900 });
        expect(stats.cleared).toEqual([]);
        expect(stats.played).toBe(3);
    });
});
