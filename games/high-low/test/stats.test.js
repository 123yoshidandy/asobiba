import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordSolo } from '../public/js/stats.js';

const player = (over) => ({ score: 0, best: 0, correct: 0, misses: 0, ties: 0, ...over });

describe('1人用の成績', () => {
    it('壊れた保存は、空の成績にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats('x')).toEqual(emptyStats());
        expect(normalizeStats({ plays: -1, best: { score: 'a', streak: 2.5 }, correct: 3 })).toEqual({ ...emptyStats(), correct: 3 });
    });

    it('自己ベストは、2回目以降に上回ったときだけ更新の印を出す', () => {
        const stats = emptyStats();
        expect(recordSolo(stats, player({ score: 100, best: 5, correct: 8, misses: 3 }))).toEqual({ score: false, streak: false });
        expect(recordSolo(stats, player({ score: 150, best: 4, correct: 9, misses: 3 }))).toEqual({ score: true, streak: false });
        expect(recordSolo(stats, player({ score: 90, best: 7, correct: 4, misses: 3 }))).toEqual({ score: false, streak: true });
        expect(stats).toMatchObject({ plays: 3, best: { score: 150, streak: 7 }, correct: 21 });
        expect(stats.guesses).toBe(11 + 12 + 7);
    });
});
