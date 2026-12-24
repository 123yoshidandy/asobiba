import { describe, it, expect } from 'vitest';
import { bestText, normalizeStats, recordGame } from '../public/js/stats.js';

describe('最高記録', () => {
    it('曲と難しさごとに、最高の得点・コンボ・全部つないだかを残す', () => {
        const stats = normalizeStats({ 'dawn:normal': { score: 'x' } });
        expect(bestText(stats, 'dawn', 'normal')).toBe('まだ記録がありません');
        expect(recordGame(stats, 'dawn', 'normal', { score: 900000, combo: 30, full: false }).best).toBe(true);
        expect(recordGame(stats, 'dawn', 'normal', { score: 800000, combo: 50, full: false }).best).toBe(false);
        expect(bestText(stats, 'dawn', 'normal')).toBe('最高 900,000（A）・50 コンボ');
        recordGame(stats, 'dawn', 'normal', { score: 990000, combo: 90, full: true });
        expect(bestText(stats, 'dawn', 'normal')).toBe('最高 990,000（S）・全部つないだ');
        expect(bestText(stats, 'dawn', 'easy')).toBe('まだ記録がありません');
    });
});
