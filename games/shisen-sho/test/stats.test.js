import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('時間と並べ替えの記録は、ヒントなしで上がったときだけ更新する（盤の大きさごと）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { size: 'medium', won: true, ms: 90000, shuffles: 2, hints: 0 })).toEqual({ bestMs: true, bestShuffles: true });
        expect(recordGame(stats, { size: 'medium', won: true, ms: 95000, shuffles: 0, hints: 0 })).toEqual({ bestMs: false, bestShuffles: true });
        expect(recordGame(stats, { size: 'medium', won: true, ms: 60000, shuffles: 0, hints: 2 })).toEqual({ bestMs: false, bestShuffles: false });
        expect(recordGame(stats, { size: 'medium', won: false })).toEqual({ bestMs: false, bestShuffles: false });
        expect(stats.free.medium).toEqual({ played: 4, won: 3, bestMs: 90000, bestShuffles: 0 });
        expect(stats.free.small.played).toBe(0);
        recordGame(stats, { size: 'small', won: true, ms: 30000, shuffles: 1, hints: 0 });
        expect(stats.free.small).toEqual({ played: 1, won: 1, bestMs: 30000, bestShuffles: 1 });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ free: { medium: { played: 3, won: 'x', bestMs: -1, bestShuffles: 2 } }, daily: { '2026-12-09': { ms: 5000, shuffles: 1 }, bad: { ms: 1, shuffles: 1 }, '2026-12-08': {} } });
        expect(stats.free.medium).toEqual({ played: 3, won: 0, bestMs: null, bestShuffles: 2 });
        expect(stats.daily).toEqual({ '2026-12-09': { ms: 5000, shuffles: 1 } });
    });

    it('今日の問題の連続日数を数える', () => {
        const stats = emptyStats();
        const today = '2026-12-09';
        expect(dailyStreak(stats, today)).toBe(0);
        recordDaily(stats, addDays(today, -2), { ms: 1000, shuffles: 0 });
        recordDaily(stats, addDays(today, -1), { ms: 1000, shuffles: 0 });
        expect(dailyStreak(stats, today)).toBe(2);
        recordDaily(stats, today, { ms: 1000, shuffles: 0 });
        expect(dailyStreak(stats, today)).toBe(3);
        expect(dailyStreak(stats, addDays(today, 2))).toBe(0);
    });

    it('今日の問題の記録は、新しい日から決まった日数分だけ残す', () => {
        const stats = emptyStats();
        for (let i = 0; i < DAILY_KEEP + 10; i++) recordDaily(stats, addDays('2026-01-01', i), { ms: 1000, shuffles: 0 });
        expect(Object.keys(stats.daily)).toHaveLength(DAILY_KEEP);
        expect(stats.daily[addDays('2026-01-01', DAILY_KEEP + 9)]).toBeTruthy();
        expect(stats.daily['2026-01-01']).toBeUndefined();
    });

    it('時間を分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
