import { describe, it, expect } from 'vitest';
import { normalizeStats, recordClear, recordText } from '../public/js/stats.js';

describe('記録', () => {
    it('壊れた値は 0 にし、はずれもヒントもなしを数える', () => {
        const stats = normalizeStats({ easy: { cleared: -1 } });
        expect(stats.easy).toEqual({ cleared: 0, perfect: 0 });
        expect(recordClear(stats, { level: 'easy', misses: 0, hinted: [] }).perfect).toBe(true);
        expect(recordClear(stats, { level: 'easy', misses: 2, hinted: [] }).perfect).toBe(false);
        expect(stats.easy).toEqual({ cleared: 2, perfect: 1 });
        expect(recordText(stats, 'easy')).toContain('2回');
    });
});
