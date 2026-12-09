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

    it('配置は、日付と A・K の設定で決まり、必ず解ける', () => {
        expect(dailyBaseSeed('2026-12-09', false)).toBe(dailyBaseSeed('2026-12-09', false));
        expect(dailyBaseSeed('2026-12-09', false)).not.toBe(dailyBaseSeed('2026-12-10', false));
        expect(dailyBaseSeed('2026-12-09', false)).not.toBe(dailyBaseSeed('2026-12-09', true));
        for (const wrap of [false, true]) {
            for (const key of ['2026-12-09', '2026-12-10', '2027-01-01']) {
                const seed = pickSolvableSeed(dailyBaseSeed(key, wrap), { wrap });
                expect(pickSolvableSeed(dailyBaseSeed(key, wrap), { wrap })).toBe(seed);
                expect(solve(createGame({ seed, wrap })).status).toBe('solved');
            }
        }
        expect(dailyResultId('2026-12-09', false)).toBe('golf-solitaire-daily-2026-12-09-plain');
        expect(dailyResultId('2026-12-09', true)).toBe('golf-solitaire-daily-2026-12-09-wrap');
    });

    it('進み具合を、日付と設定ごとに読み書きする', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key, false).status).toBe('new');
        let saved = withDailyEntry(null, key, false, { seed: 5, commands: [{ type: 'draw' }], elapsed: 1000, hints: 0 });
        expect(dailyStatus(saved, key, false).status).toBe('playing');
        expect(dailyStatus(saved, key, true).status).toBe('new');
        saved = withDailyEntry(saved, key, true, { seed: 6, done: { left: 0, ms: 90000, hints: 1 } });
        expect(dailyStatus(saved, key, true)).toEqual({ status: 'done', entry: { seed: 6, done: { left: 0, ms: 90000, hints: 1 } } });
        expect(dailyStatus(saved, key, false).status).toBe('playing');
        // 日付が変わったら、前の日の分は読まない
        expect(dailyStatus(saved, '2026-12-10', false).status).toBe('new');
        expect(withDailyEntry(saved, '2026-12-10', false, { seed: 1, commands: [] }).games).toEqual({ plain: { seed: 1, commands: [] } });
    });

    it('壊れた保存は、まだ遊んでいないものとして読む', () => {
        expect(dailyStatus('x', '2026-12-09', false).status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { plain: { seed: 'a' } } }, '2026-12-09', false).status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { plain: { seed: 1, done: {} } } }, '2026-12-09', false).status).toBe('new');
    });
});
