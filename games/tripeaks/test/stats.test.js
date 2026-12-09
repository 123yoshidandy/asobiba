import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('点とタイムの記録は、ヒントなしで上がったときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { won: true, score: 200, ms: 90000, hints: 0 })).toEqual({ bestScore: true, bestMs: true });
        expect(recordGame(stats, { won: true, score: 300, ms: 95000, hints: 0 })).toEqual({ bestScore: true, bestMs: false });
        expect(recordGame(stats, { won: true, score: 400, ms: 60000, hints: 2 })).toEqual({ bestScore: false, bestMs: false });
        expect(recordGame(stats, { won: false })).toEqual({ bestScore: false, bestMs: false });
        expect(stats.free).toEqual({ played: 4, won: 3, bestScore: 300, bestMs: 90000 });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ free: { played: 3, won: 'x', bestScore: -1, bestMs: 5000 }, daily: { '2026-12-09': { score: 100, ms: 5000 }, bad: { score: 1, ms: 1 }, '2026-12-08': {} } });
        expect(stats.free).toEqual({ played: 3, won: 0, bestScore: null, bestMs: 5000 });
        expect(stats.daily).toEqual({ '2026-12-09': { score: 100, ms: 5000 } });
    });

    it('今日の問題の連続日数を数える', () => {
        const stats = emptyStats();
        const today = '2026-12-09';
        expect(dailyStreak(stats, today)).toBe(0);
        recordDaily(stats, addDays(today, -2), { score: 100, ms: 1000 });
        recordDaily(stats, addDays(today, -1), { score: 100, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(2);
        recordDaily(stats, today, { score: 100, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(3);
        expect(dailyStreak(stats, addDays(today, 2))).toBe(0);
    });

    it('今日の問題の記録は、新しい日から決まった日数分だけ残す', () => {
        const stats = emptyStats();
        for (let i = 0; i < DAILY_KEEP + 10; i++) recordDaily(stats, addDays('2026-01-01', i), { score: 100, ms: 1000 });
        expect(Object.keys(stats.daily).length).toBe(DAILY_KEEP);
        expect(stats.daily[addDays('2026-01-01', DAILY_KEEP + 9)]).toBeTruthy();
    });

    it('タイムを分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
