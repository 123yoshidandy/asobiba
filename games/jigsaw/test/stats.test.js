import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('最短の時間は、ヒントなしで上がったときだけ更新する（ピース数ごと）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { count: 24, won: true, ms: 90000, hints: 0 })).toEqual({ bestMs: true });
        expect(recordGame(stats, { count: 24, won: true, ms: 95000, hints: 0 })).toEqual({ bestMs: false });
        expect(recordGame(stats, { count: 24, won: true, ms: 60000, hints: 2 })).toEqual({ bestMs: false });
        expect(recordGame(stats, { count: 24, won: false })).toEqual({ bestMs: false });
        expect(stats.free[24]).toEqual({ played: 4, won: 3, bestMs: 90000 });
        expect(stats.free[12].played).toBe(0);
        recordGame(stats, { count: 96, won: true, ms: 300000, hints: 0 });
        expect(stats.free[96]).toEqual({ played: 1, won: 1, bestMs: 300000 });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ free: { 24: { played: 3, won: 'x', bestMs: -1 }, 7: { played: 9 } }, daily: { '2026-12-09': { ms: 5000 }, bad: { ms: 1 }, '2026-12-08': {} } });
        expect(stats.free[24]).toEqual({ played: 3, won: 0, bestMs: null });
        expect(stats.free[7]).toBeUndefined();
        expect(stats.daily).toEqual({ '2026-12-09': { ms: 5000 } });
    });

    it('今日の問題の連続の日数', () => {
        const stats = emptyStats();
        for (const key of ['2026-12-05', '2026-12-07', '2026-12-08', '2026-12-09']) recordDaily(stats, key, { ms: 1000 });
        expect(dailyStreak(stats, '2026-12-09')).toBe(3);
        expect(dailyStreak(stats, '2026-12-10')).toBe(3);
        expect(dailyStreak(stats, '2026-12-11')).toBe(0);
    });

    it('今日の問題の記録は、新しい日から DAILY_KEEP 日分だけ残す', () => {
        const stats = emptyStats();
        let key = '2026-01-01';
        for (let i = 0; i < DAILY_KEEP + 10; i++) {
            recordDaily(stats, key, { ms: 1000 });
            key = addDays(key, 1);
        }
        expect(Object.keys(stats.daily)).toHaveLength(DAILY_KEEP);
        expect(stats.daily['2026-01-01']).toBeUndefined();
    });

    it('時間の表示', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
