import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, recordDaily, dailyStreak, formatTime, formatScore, DAILY_KEEP } from '../public/js/stats.js';
import { addDays } from '../public/js/daily.js';

describe('記録', () => {
    it('最高点は、ヒントなしで終わったときだけ更新する（モードごと）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { mode: 'moves', score: 2500, cleared: true })).toEqual({ best: true });
        expect(recordGame(stats, { mode: 'moves', score: 2000, cleared: false })).toEqual({ best: false });
        expect(recordGame(stats, { mode: 'moves', score: 9000, cleared: true, hints: 2 })).toEqual({ best: false });
        expect(stats.moves).toEqual({ played: 3, cleared: 2, best: 2500 });
        expect(recordGame(stats, { mode: 'time', score: 1800 })).toEqual({ best: true });
        expect(stats.time).toEqual({ played: 1, best: 1800 });
        expect(stats.moves.played).toBe(3);
    });

    it('ゆっくりは、最大の連鎖を記録する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { mode: 'relax', score: 400, maxChain: 3 })).toEqual({ best: true });
        expect(recordGame(stats, { mode: 'relax', score: 900, maxChain: 2 })).toEqual({ best: false });
        expect(recordGame(stats, { mode: 'relax', score: 100, maxChain: 5, hints: 1 })).toEqual({ best: false });
        expect(stats.relax).toEqual({ played: 3, bestChain: 3 });
    });

    it('途中でやめたときは、回数だけ数える', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { mode: 'moves' })).toEqual({ best: false });
        expect(stats.moves).toEqual({ played: 1, cleared: 0, best: null });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({
            moves: { played: 3, cleared: 'x', best: -1 }, time: { played: 2, best: 900 }, relax: 5,
            daily: { '2026-12-09': { score: 5000, cleared: true }, bad: { score: 1, cleared: true }, '2026-12-08': {} }
        });
        expect(stats.moves).toEqual({ played: 3, cleared: 0, best: null });
        expect(stats.time).toEqual({ played: 2, best: 900 });
        expect(stats.relax).toEqual(emptyStats().relax);
        expect(stats.daily).toEqual({ '2026-12-09': { score: 5000, cleared: true } });
    });

    it('今日の問題を続けて遊んだ日数を数える', () => {
        const stats = emptyStats();
        const today = '2026-12-09';
        expect(dailyStreak(stats, today)).toBe(0);
        recordDaily(stats, addDays(today, -2), { score: 1000, cleared: false });
        recordDaily(stats, addDays(today, -1), { score: 3000, cleared: true });
        expect(dailyStreak(stats, today)).toBe(2);
        recordDaily(stats, today, { score: 2500, cleared: true });
        expect(dailyStreak(stats, today)).toBe(3);
        expect(dailyStreak(stats, addDays(today, 2))).toBe(0);
    });

    it('今日の問題の記録は、新しい日から決まった日数分だけ残す', () => {
        const stats = emptyStats();
        for (let i = 0; i < DAILY_KEEP + 10; i++) recordDaily(stats, addDays('2026-01-01', i), { score: 1000, cleared: false });
        expect(Object.keys(stats.daily)).toHaveLength(DAILY_KEEP);
        expect(stats.daily[addDays('2026-01-01', DAILY_KEEP + 9)]).toBeTruthy();
        expect(stats.daily['2026-01-01']).toBeUndefined();
    });

    it('時間と点を表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(42000)).toBe('0:42');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
        expect(formatScore(1230)).toBe('1,230');
        expect(formatScore(75)).toBe('75');
    });
});
