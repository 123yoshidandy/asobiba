import { describe, it, expect } from 'vitest';
import { normalizeStats, recordGame, bestText } from '../public/js/stats.js';

describe('記録', () => {
    it('難しさごとに、最高得点と全面突破の回数を残す', () => {
        const stats = normalizeStats(null);
        expect(bestText(stats, 'normal')).toBe('まだ記録がありません');
        expect(recordGame(stats, { level: 'normal', phase: 'over', score: 1200 }).best).toBe(true);
        expect(recordGame(stats, { level: 'normal', phase: 'clear', score: 900 }).best).toBe(false);
        expect(bestText(stats, 'normal')).toBe('最高 1,200 点・全面突破 1 回');
        expect(bestText(stats, 'easy')).toBe('まだ記録がありません');
    });
});
