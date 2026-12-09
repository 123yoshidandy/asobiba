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

    it('配置は、日付とマークの種類の数で決まる。やさしい・ふつうは、必ず解ける', () => {
        const key = '2026-12-09';
        expect(dailyBaseSeed(key, 1)).toBe(dailyBaseSeed(key, 1));
        expect(dailyBaseSeed(key, 1)).not.toBe(dailyBaseSeed(key, 2));
        expect(dailyBaseSeed(key, 1)).not.toBe(dailyBaseSeed('2026-12-10', 1));
        for (const suits of [1, 2]) {
            const seed = pickSolvableSeed(dailyBaseSeed(key, suits), suits);
            expect(pickSolvableSeed(dailyBaseSeed(key, suits), suits)).toBe(seed);
            expect(solve(createGame({ seed, suits }), { maxNodes: 60000 }).status).toBe('solved');
        }
        expect(dailyResultId(key, 4)).toBe('spider-daily-2026-12-09-4');
    });

    it('進み具合を、日付とマークの種類の数ごとに読み書きする', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key, 1).status).toBe('new');
        let saved = withDailyEntry(null, key, 1, { seed: 5, commands: [{ type: 'deal' }], elapsed: 1000, hints: 0, undos: 0 });
        expect(dailyStatus(saved, key, 1).status).toBe('playing');
        expect(dailyStatus(saved, key, 2).status).toBe('new');
        saved = withDailyEntry(saved, key, 2, { seed: 6, done: { moves: 220, ms: 900000, hints: 1, undos: 3 } });
        expect(dailyStatus(saved, key, 2)).toEqual({ status: 'done', entry: { seed: 6, done: { moves: 220, ms: 900000, hints: 1, undos: 3 } } });
        expect(dailyStatus(saved, key, 1).status).toBe('playing');
        // 日付が変わったら、前の日の分は読まない。書くと、前の日の分は消える
        expect(dailyStatus(saved, '2026-12-10', 1).status).toBe('new');
        const next = withDailyEntry(saved, '2026-12-10', 1, { seed: 7, commands: [], elapsed: 0, hints: 0, undos: 0 });
        expect(next).toEqual({ key: '2026-12-10', games: { 1: { seed: 7, commands: [], elapsed: 0, hints: 0, undos: 0 } } });
    });

    it('壊れた保存は、まだ遊んでいないものとして読む', () => {
        expect(dailyStatus('x', '2026-12-09', 1).status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { 1: { seed: 'a' } } }, '2026-12-09', 1).status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { 1: { seed: 1, done: {} } } }, '2026-12-09', 1).status).toBe('new');
    });
});
