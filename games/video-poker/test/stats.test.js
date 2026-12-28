import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordHint, recordDaily, dailyStreak, formatDelta, DAILY_KEEP } from '../public/js/stats.js';

describe('記録', () => {
    it('勝ちと最高のクレジット：ヒントを使った回は最高を更新しない', () => {
        const stats = emptyStats();
        expect(recordGame(stats, 100, { won: true, credits: 1500, bestPayout: 250, hints: 0 })).toEqual({ bestCredits: true });
        expect(recordGame(stats, 100, { won: true, credits: 1800, bestPayout: 100, hints: 2 })).toEqual({ bestCredits: false });
        expect(recordGame(stats, 100, { won: true, credits: 1400, hints: 0 })).toEqual({ bestCredits: false });
        recordGame(stats, 100, { won: false });
        expect(stats.free[100]).toEqual({ played: 4, won: 3, bestCredits: 1500, bestPayout: 250 });
        expect(stats.free[50].played).toBe(0);
    });

    it('ヒントを使った回数を数える', () => {
        const stats = emptyStats();
        recordHint(stats);
        recordHint(stats);
        expect(stats.hints).toBe(2);
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats('x')).toEqual(emptyStats());
        const stats = normalizeStats({ free: { 50: { played: 'a', won: -1, bestCredits: 'x', bestPayout: 5.5 }, 100: { played: 3, won: 1, bestCredits: 1200, bestPayout: 50 } }, hints: 4, daily: { '2026-12-10': { credits: 900, hints: 1 }, bad: { credits: 1 }, '2026-12-09': { credits: 'x' } } });
        expect(stats.free[50]).toEqual({ played: 0, won: 0, bestCredits: null, bestPayout: 0 });
        expect(stats.free[100]).toEqual({ played: 3, won: 1, bestCredits: 1200, bestPayout: 50 });
        expect(stats.hints).toBe(4);
        expect(Object.keys(stats.daily)).toEqual(['2026-12-10']);
    });

    it('今日の問題：新しい日から DAILY_KEEP 日分だけ残し、続けた日数を数える', () => {
        const stats = emptyStats();
        recordDaily(stats, '2026-12-08', { credits: 1100 });
        recordDaily(stats, '2026-12-09', { credits: 900, hints: 2 });
        expect(dailyStreak(stats, '2026-12-09')).toBe(2);
        expect(dailyStreak(stats, '2026-12-10')).toBe(2); // 今日はまだでも、昨日までの連続
        expect(dailyStreak(stats, '2026-12-12')).toBe(0);
        for (let i = 0; i < DAILY_KEEP + 5; i++) recordDaily(stats, `2027-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, { credits: 1000 });
        expect(Object.keys(stats.daily)).toHaveLength(DAILY_KEEP);
    });

    it('増減の表示', () => {
        expect(formatDelta(1250)).toBe('+250');
        expect(formatDelta(700)).toBe('−300');
        expect(formatDelta(1000)).toBe('±0');
    });
});

describe('ヒントを使った回', () => {
    it('1回の最高の配当も更新しない', () => {
        const stats = emptyStats();
        recordGame(stats, 50, { won: true, credits: 1200, bestPayout: 45, hints: 0 });
        recordGame(stats, 50, { won: true, credits: 5000, bestPayout: 4000, hints: 1 });
        expect(stats.free[50]).toEqual({ played: 2, won: 2, bestCredits: 1200, bestPayout: 45 });
    });
});
