import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('手数・タイム・点の記録は、ヒントなしで上がったときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, 1, { won: true, moves: 220, ms: 900000, score: 1080, hints: 0 })).toEqual({ bestMoves: true, bestMs: true, bestScore: true });
        expect(recordGame(stats, 1, { won: true, moves: 200, ms: 950000, score: 1100, hints: 0 })).toEqual({ bestMoves: true, bestMs: false, bestScore: true });
        expect(recordGame(stats, 1, { won: true, moves: 150, ms: 600000, score: 1150, hints: 2 })).toEqual({ bestMoves: false, bestMs: false, bestScore: false });
        expect(recordGame(stats, 1, { won: false })).toEqual({ bestMoves: false, bestMs: false, bestScore: false });
        expect(stats.free[1]).toEqual({ played: 4, won: 3, bestMoves: 200, bestMs: 900000, bestScore: 1100 });
        expect(stats.free[4]).toEqual({ played: 0, won: 0, bestMoves: null, bestMs: null, bestScore: null });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ free: { 1: { played: 3, won: 'x', bestMoves: -1, bestMs: 5000, bestScore: 900 }, 3: {} }, daily: { '2026-12-09:1': { moves: 100, ms: 5000, score: 1000 }, bad: { moves: 1, ms: 1 }, '2026-12-08:3': { moves: 1, ms: 1 } } });
        expect(stats.free[1]).toEqual({ played: 3, won: 0, bestMoves: null, bestMs: 5000, bestScore: 900 });
        expect(Object.keys(stats.free)).toEqual(['1', '2', '4']);
        expect(stats.daily).toEqual({ '2026-12-09:1': { moves: 100, ms: 5000, score: 1000 } });
    });

    it('今日の問題の連続日数を数える（マークの種類の数はどれでもよい）', () => {
        const stats = emptyStats();
        const today = '2026-12-09';
        expect(dailyStreak(stats, today)).toBe(0);
        recordDaily(stats, addDays(today, -2), 4, { moves: 100, ms: 1000 });
        recordDaily(stats, addDays(today, -1), 1, { moves: 100, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(2);
        recordDaily(stats, today, 1, { moves: 100, ms: 1000 });
        recordDaily(stats, today, 2, { moves: 100, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(3);
        expect(dailyStreak(stats, addDays(today, 2))).toBe(0);
    });

    it('今日の問題の記録は、新しい日から決まった日数分だけ残す', () => {
        const stats = emptyStats();
        for (let i = 0; i < DAILY_KEEP + 10; i++) recordDaily(stats, addDays('2026-01-01', i), 1, { moves: 100, ms: 1000 });
        expect(Object.keys(stats.daily).length).toBeLessThanOrEqual(DAILY_KEEP * 3);
        expect(stats.daily[`${addDays('2026-01-01', DAILY_KEEP + 9)}:1`]).toBeTruthy();
    });

    it('タイムを分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
