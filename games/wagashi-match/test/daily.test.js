import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailySeed, dailyResultId, dailyStatus, DAILY_MODE } from '../public/js/daily.js';
import { createGame, replay, hasMove } from '../public/js/game.js';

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

    it('問題は、日付で決まる（手数制限。同じ日なら、だれが開いても同じ盤）', () => {
        const key = '2026-12-09';
        expect(DAILY_MODE).toBe('moves');
        expect(dailySeed(key)).toBe(dailySeed(key));
        expect(dailySeed(key)).not.toBe(dailySeed('2026-12-10'));
        const a = createGame({ seed: dailySeed(key), mode: DAILY_MODE });
        const b = createGame({ seed: dailySeed(key), mode: DAILY_MODE });
        expect(a.tiles).toEqual(b.tiles);
        expect(a.movesLimit).toBe(20);
        expect(dailyResultId(key)).toBe('wagashi-match-daily-2026-12-09');
    });

    it('1年分の日付で、盤が作れて、動かせる手がある', () => {
        let key = '2026-12-09';
        for (let i = 0; i < 60; i++) {
            const game = createGame({ seed: dailySeed(key), mode: DAILY_MODE });
            expect(hasMove(game)).toBe(true);
            expect(replay({ seed: dailySeed(key), mode: DAILY_MODE })).toEqual(game);
            key = addDays(key, 6);
        }
    });

    it('進み具合を読む（遊びかけ・終わった・まだ）', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key).status).toBe('new');
        expect(dailyStatus({ key, seed: 5, commands: [], hints: 0 }, key).status).toBe('playing');
        const done = { key, seed: 6, done: { score: 2500, cleared: true, maxChain: 4, hints: 1 } };
        expect(dailyStatus(done, key)).toEqual({ status: 'done', entry: done });
        // 日付が変わったら、前の日の分は読まない
        expect(dailyStatus(done, '2026-12-10').status).toBe('new');
    });

    it('壊れた保存は、まだ遊んでいないものとして読む', () => {
        expect(dailyStatus('x', '2026-12-09').status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', seed: 'a', commands: [] }, '2026-12-09').status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', seed: 3, done: {} }, '2026-12-09').status).toBe('new');
    });
});
