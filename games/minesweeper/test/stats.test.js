import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('最短のタイムは、ヒントも元に戻すも使わずに解いたときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, 'beginner', { won: true, ms: 90000 })).toEqual({ bestMs: true });
        expect(recordGame(stats, 'beginner', { won: true, ms: 95000 })).toEqual({ bestMs: false });
        expect(recordGame(stats, 'beginner', { won: true, ms: 60000, assisted: true })).toEqual({ bestMs: false });
        expect(recordGame(stats, 'beginner', { won: false, ms: 1000 })).toEqual({ bestMs: false });
        expect(recordGame(stats, 'beginner', { won: true, ms: 80000 })).toEqual({ bestMs: true });
        expect(stats.free.beginner).toEqual({ played: 5, won: 4, bestMs: 80000 });
        expect(stats.free.expert).toEqual({ played: 0, won: 0, bestMs: null });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ free: { beginner: { played: 3, won: 'x', bestMs: -1 }, expert: { played: 2, won: 1, bestMs: 5000 }, hard: {} }, daily: { '2026-12-09:beginner': { ms: 5000 }, bad: { ms: 1 }, '2026-12-08:expert': {} } });
        expect(stats.free.beginner).toEqual({ played: 3, won: 0, bestMs: null });
        expect(stats.free.expert).toEqual({ played: 2, won: 1, bestMs: 5000 });
        expect(Object.keys(stats.free)).toEqual(['beginner', 'intermediate', 'expert']);
        expect(stats.daily).toEqual({ '2026-12-09:beginner': { ms: 5000 } });
    });

    it('今日の問題の連続日数を数える（難しさはどれでもよい）', () => {
        const stats = emptyStats();
        const today = '2026-12-09';
        expect(dailyStreak(stats, today)).toBe(0);
        recordDaily(stats, addDays(today, -2), 'expert', { ms: 1000 });
        recordDaily(stats, addDays(today, -1), 'beginner', { ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(2);
        recordDaily(stats, today, 'beginner', { ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(3);
        expect(dailyStreak(stats, addDays(today, 2))).toBe(0);
    });

    it('今日の問題は、同じ日・難しさなら早いほうを残す。新しい日から決まった日数分だけ残す', () => {
        const stats = emptyStats();
        recordDaily(stats, '2026-12-09', 'beginner', { ms: 5000 });
        recordDaily(stats, '2026-12-09', 'beginner', { ms: 9000 });
        recordDaily(stats, '2026-12-09', 'beginner', { ms: 3000 });
        expect(stats.daily['2026-12-09:beginner']).toEqual({ ms: 3000 });
        for (let i = 0; i < DAILY_KEEP + 10; i++) recordDaily(stats, addDays('2026-01-01', i), 'beginner', { ms: 1000 });
        expect(Object.keys(stats.daily).length).toBeLessThanOrEqual(DAILY_KEEP * 3);
        expect(stats.daily[`${addDays('2026-01-01', DAILY_KEEP + 9)}:beginner`]).toBeTruthy();
    });

    it('タイムを分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
