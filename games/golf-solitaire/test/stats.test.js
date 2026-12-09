import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, modeOf, recordFree, recordRound, recordDaily, dailyStreak, formatTime, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('練習：残り枚数の最少とタイムの最短は、ヒントなしのときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordFree(stats, false, { cleared: false, left: 5, ms: 90000 })).toEqual({ bestLeft: true, bestMs: false });
        expect(recordFree(stats, false, { cleared: true, left: 0, ms: 95000 })).toEqual({ bestLeft: true, bestMs: true });
        expect(recordFree(stats, false, { cleared: true, left: 0, ms: 60000, hints: 2 })).toEqual({ bestLeft: false, bestMs: false });
        expect(recordFree(stats, false, { cleared: true, left: 0, ms: 80000 })).toEqual({ bestLeft: false, bestMs: true });
        expect(recordFree(stats, false, {})).toEqual({ bestLeft: false, bestMs: false }); // やめた
        expect(modeOf(stats, false).free).toEqual({ played: 5, won: 3, bestLeft: 0, bestMs: 80000 });
    });

    it('記録は、A と K の設定ごとに分ける', () => {
        const stats = emptyStats();
        recordFree(stats, true, { cleared: true, left: 0, ms: 1000 });
        expect(modeOf(stats, true).free.played).toBe(1);
        expect(modeOf(stats, false).free.played).toBe(0);
    });

    it('ラウンド：合計の最少は、ヒントなしのときだけ更新し、合計がパー以下なら勝ち', () => {
        const stats = emptyStats();
        expect(recordRound(stats, false, { total: 30 })).toEqual({ bestTotal: true });
        expect(recordRound(stats, false, { total: 20 })).toEqual({ bestTotal: true });
        expect(recordRound(stats, false, { total: 10, hints: 1 })).toEqual({ bestTotal: false });
        expect(recordRound(stats, false, { total: 25 })).toEqual({ bestTotal: false });
        expect(recordRound(stats, false, {})).toEqual({ bestTotal: false }); // やめた
        expect(modeOf(stats, false).round).toEqual({ played: 5, won: 3, bestTotal: 20 });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({
            modes: { plain: { free: { played: 3, won: 'x', bestLeft: -1, bestMs: 5000 }, round: { played: 2, won: 1, bestTotal: 0 } }, wrap: 5 },
            daily: { '2026-12-09': { left: 0, ms: 5000 }, bad: { left: 1, ms: 1 }, '2026-12-08': {} }
        });
        expect(stats.modes.plain.free).toEqual({ played: 3, won: 0, bestLeft: null, bestMs: 5000 });
        expect(stats.modes.plain.round).toEqual({ played: 2, won: 1, bestTotal: 0 });
        expect(stats.modes.wrap).toEqual(emptyStats().modes.wrap);
        expect(stats.daily).toEqual({ '2026-12-09': { left: 0, ms: 5000 } });
    });

    it('今日の問題の連続日数は、全部取った日だけ数える', () => {
        const stats = emptyStats();
        const today = '2026-12-09';
        expect(dailyStreak(stats, today)).toBe(0);
        recordDaily(stats, addDays(today, -3), { left: 0, ms: 1000 });
        recordDaily(stats, addDays(today, -2), { left: 2, ms: 1000 });
        recordDaily(stats, addDays(today, -1), { left: 0, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(1);
        recordDaily(stats, addDays(today, -2), { left: 0, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(3);
        recordDaily(stats, today, { left: 0, ms: 1000 });
        expect(dailyStreak(stats, today)).toBe(4);
        expect(dailyStreak(stats, addDays(today, 2))).toBe(0);
    });

    it('今日の問題の記録は、新しい日から決まった日数分だけ残す', () => {
        const stats = emptyStats();
        for (let i = 0; i < DAILY_KEEP + 10; i++) recordDaily(stats, addDays('2026-01-01', i), { left: 0, ms: 1000 });
        expect(Object.keys(stats.daily).length).toBe(DAILY_KEEP);
        expect(stats.daily[addDays('2026-01-01', DAILY_KEEP + 9)]).toBeTruthy();
    });

    it('タイムを分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
