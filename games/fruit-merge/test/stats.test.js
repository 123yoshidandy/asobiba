import { describe, it, expect } from 'vitest';
import { bestText, emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';

describe('記録', () => {
    it('最高得点と、いちばん大きい果物を残す', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { score: 300, best: 6 }).best).toBe(true);
        expect(recordGame(stats, { score: 100, best: 3 }).best).toBe(false);
        expect(stats).toEqual({ played: 2, bestScore: 300, bestFruit: 6 });
        expect(bestText(stats)).toContain('りんご');
    });

    it('壊れた保存でも投げない', () => {
        expect(normalizeStats(5)).toEqual(emptyStats());
    });
});
