import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailyBaseSeed, dailyStart, dailyResultId, dailyStatus, withDailyEntry } from '../public/js/daily.js';
import { createGame, LEVEL_IDS, LEVELS } from '../public/js/game.js';
import { pickLayout, solvesFrom } from '../public/js/solver.js';
import { makeMines } from '../public/js/game.js';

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

    it('盤は、日付と難しさで決まり、運に頼らず解ける', () => {
        const key = '2026-12-09';
        expect(dailyBaseSeed(key, 'beginner')).toBe(dailyBaseSeed(key, 'beginner'));
        expect(dailyBaseSeed(key, 'beginner')).not.toBe(dailyBaseSeed(key, 'expert'));
        expect(dailyBaseSeed(key, 'beginner')).not.toBe(dailyBaseSeed('2026-12-10', 'beginner'));
        for (const level of LEVEL_IDS) {
            const start = dailyStart(key, level);
            expect(start).toBe(dailyStart(key, level));
            expect(start).toBeGreaterThanOrEqual(0);
            expect(start).toBeLessThan(LEVELS[level].cols * LEVELS[level].rows);
            const picked = pickLayout(dailyBaseSeed(key, level), level, start, { limit: 2000 });
            expect(picked).toEqual(pickLayout(dailyBaseSeed(key, level), level, start, { limit: 2000 }));
            expect(picked.solved).toBe(true);
            expect(solvesFrom(level, makeMines(level, picked.layout, start), start).solved).toBe(true);
            expect(createGame({ seed: dailyBaseSeed(key, level), level, start, layout: picked.layout }).status).toBe('playing');
        }
        expect(dailyResultId(key, 'expert')).toBe('minesweeper-daily-2026-12-09-expert');
    });

    it('進み具合を、日付と難しさごとに読み書きする', () => {
        const key = '2026-12-09';
        const playing = { seed: 5, start: 3, layout: 8, commands: [{ type: 'open', i: 4 }], elapsed: 1000, hints: 0, undos: 0 };
        expect(dailyStatus(null, key, 'beginner').status).toBe('new');
        let saved = withDailyEntry(null, key, 'beginner', playing);
        expect(dailyStatus(saved, key, 'beginner').status).toBe('playing');
        expect(dailyStatus(saved, key, 'expert').status).toBe('new');
        const done = { seed: 6, start: 1, layout: 2, done: { ms: 90000, hints: 1, undos: 0 } };
        saved = withDailyEntry(saved, key, 'expert', done);
        expect(dailyStatus(saved, key, 'expert')).toEqual({ status: 'done', entry: done });
        expect(dailyStatus(saved, key, 'beginner').status).toBe('playing');
        // 日付が変わったら、前の日の分は読まない。書くと、前の日の分は消える
        expect(dailyStatus(saved, '2026-12-10', 'beginner').status).toBe('new');
        expect(withDailyEntry(saved, '2026-12-10', 'beginner', playing)).toEqual({ key: '2026-12-10', games: { beginner: playing } });
    });

    it('壊れた保存は、まだ遊んでいないものとして読む', () => {
        expect(dailyStatus('x', '2026-12-09', 'beginner').status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { beginner: { seed: 'a' } } }, '2026-12-09', 'beginner').status).toBe('new');
        expect(dailyStatus({ key: '2026-12-09', games: { beginner: { seed: 1, start: 1, layout: 1, done: {} } } }, '2026-12-09', 'beginner').status).toBe('new');
    });
});
