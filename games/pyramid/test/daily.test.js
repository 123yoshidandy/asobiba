import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailyBaseSeed, dailyResultId, dailyStatus, withDailyEntry } from '../public/js/daily.js';
import { createGame } from '../public/js/game.js';
import { pickSolvableSeed, solve } from '../public/js/solver.js';

describe('今日の問題', () => {
    it('日付は日本時間で決まる', () => {
        expect(jstDateKey(Date.UTC(2026, 11, 8, 14, 59))).toBe('2026-12-08');
        expect(jstDateKey(Date.UTC(2026, 11, 8, 15, 0))).toBe('2026-12-09');
        expect(jstDateKey(new Date(Date.UTC(2026, 11, 31, 15, 0)))).toBe('2027-01-01');
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
        expect(dateLabel('2026-12-09')).toBe('12月9日');
        expect(isDateKey('2026-12-09')).toBe(true);
        expect(isDateKey('12/9')).toBe(false);
    });

    it('配置は、日付とめくり直しの回数で決まり、必ず解ける', () => {
        const key = '2026-12-09';
        expect(dailyBaseSeed(key, 2)).toBe(dailyBaseSeed(key, 2));
        expect(dailyBaseSeed(key, 2)).not.toBe(dailyBaseSeed(key, 3));
        expect(dailyBaseSeed(key, 2)).not.toBe(dailyBaseSeed('2026-12-10', 2));
        for (const redeals of [1, 2, 3, 0]) {
            const seed = pickSolvableSeed(dailyBaseSeed(key, redeals), redeals);
            expect(pickSolvableSeed(dailyBaseSeed(key, redeals), redeals)).toBe(seed);
            expect(solve(createGame({ seed, redeals })).status).toBe('solved');
        }
        expect(dailyResultId(key, 3)).toBe('pyramid-daily-2026-12-09-3');
    });

    it('進み具合を、日付とめくり直しの回数ごとに読み書きする', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key, 2).status).toBe('new');
        let saved = withDailyEntry(null, key, 2, { seed: 5, commands: [{ type: 'draw' }], elapsed: 1000, hints: 0 });
        expect(dailyStatus(saved, key, 2).status).toBe('playing');
        expect(dailyStatus(saved, key, 3).status).toBe('new');
        saved = withDailyEntry(saved, key, 3, { seed: 6, done: { moves: 60, ms: 90000, hints: 1 } });
        expect(dailyStatus(saved, key, 3)).toEqual({ status: 'done', entry: { seed: 6, done: { moves: 60, ms: 90000, hints: 1 } } });
        expect(dailyStatus(saved, key, 2).status).toBe('playing');
        // 日付が変わったら、前の日の分は読まない。書くと、前の日の分は消える
        expect(dailyStatus(saved, '2026-12-10', 2).status).toBe('new');
        const next = withDailyEntry(saved, '2026-12-10', 2, { seed: 7, commands: [], elapsed: 0, hints: 0 });
        expect(next).toEqual({ key: '2026-12-10', games: { 2: { seed: 7, commands: [], elapsed: 0, hints: 0 } } });
    });

    it('壊れた保存は、まだ遊んでいないものとして読む', () => {
        expect(dailyStatus('x', '2026-12-09', 2).status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { 2: { seed: 'a' } } }, '2026-12-09', 2).status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { 2: { seed: 1, done: {} } } }, '2026-12-09', 2).status).toBe('new');
    });
});
