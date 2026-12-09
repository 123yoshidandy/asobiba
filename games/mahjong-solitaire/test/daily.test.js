import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailySeed, dailyResultId, dailyStatus, DAILY_LAYOUT, DAILY_SHUFFLES } from '../public/js/daily.js';
import { createGame, generate, applyCommand } from '../public/js/game.js';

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

    it('問題は、日付で決まり、必ず消し切れる', () => {
        const key = '2026-12-09';
        expect(dailySeed(key)).toBe(dailySeed(key));
        expect(dailySeed(key)).not.toBe(dailySeed('2026-12-10'));
        expect(generate(dailySeed(key), DAILY_LAYOUT).tiles).toEqual(generate(dailySeed(key), DAILY_LAYOUT).tiles);
        const game = createGame({ seed: dailySeed(key), layout: DAILY_LAYOUT, maxShuffles: DAILY_SHUFFLES });
        for (const [a, b] of generate(dailySeed(key), DAILY_LAYOUT).solution) applyCommand(game, { type: 'remove', a, b });
        expect(game.won).toBe(true);
        expect(dailyResultId(key)).toBe('mahjong-solitaire-daily-2026-12-09');
    });

    it('1年分の日付で、問題が作れて、消し切れる', () => {
        let key = '2026-12-09';
        for (let i = 0; i < 40; i++) {
            const game = createGame({ seed: dailySeed(key), layout: DAILY_LAYOUT });
            for (const [a, b] of generate(dailySeed(key), DAILY_LAYOUT).solution) expect(applyCommand(game, { type: 'remove', a, b }).ok).toBe(true);
            expect(game.won).toBe(true);
            key = addDays(key, 9);
        }
    });

    it('進み具合を読む（解きかけ・上がった・まだ）', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key).status).toBe('new');
        expect(dailyStatus({ key, seed: 5, commands: [], elapsed: 0, hints: 0 }, key).status).toBe('playing');
        const done = { key, seed: 6, done: { ms: 90000, hints: 1, shuffles: 1 } };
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
