import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailyBaseSeed, dailyResultId, dailyStatus } from '../public/js/daily.js';
import { createGame } from '../public/js/game.js';
import { solve, solvableCandidates } from '../public/js/solver.js';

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

    it('問題は、日付で決まり、必ず解ける', () => {
        const key = '2026-12-09';
        expect(dailyBaseSeed(key)).toBe(dailyBaseSeed(key));
        expect(dailyBaseSeed(key)).not.toBe(dailyBaseSeed('2026-12-10'));
        const pick = (k) => [...solvableCandidates(dailyBaseSeed(k))].at(-1);
        const today = pick(key);
        expect(today.solved).toBe(true);
        expect(pick(key)).toEqual(today);
        expect(solve(createGame({ number: today.number })).status).toBe('solved');
        expect(dailyResultId(key)).toBe('freecell-daily-2026-12-09');
    });

    it('進み具合を読む（解きかけ・上がった・まだ）', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key).status).toBe('new');
        expect(dailyStatus({ key, number: 5, commands: [], elapsed: 0, hints: 0 }, key).status).toBe('playing');
        const done = { key, number: 6, done: { moves: 70, ms: 90000, hints: 1 } };
        expect(dailyStatus(done, key)).toEqual({ status: 'done', entry: done });
        // 日付が変わったら、前の日の分は読まない
        expect(dailyStatus(done, '2026-12-10').status).toBe('new');
    });

    it('壊れた保存は、まだ遊んでいないものとして読む', () => {
        expect(dailyStatus('x', '2026-12-09').status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', number: 'a', commands: [] }, '2026-12-09').status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', number: 3, done: {} }, '2026-12-09').status).toBe('new');
    });
});
