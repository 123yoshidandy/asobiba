import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailySeed, dailyOptions, dailyResultId, dailyStatus } from '../public/js/daily.js';
import { createGame, applyCommand, DAILY_ROUNDS } from '../public/js/game.js';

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

    it('配札は日付で決まり、だれが開いても同じ10回。賭けは5枚固定・ダブルアップなし・9/6', () => {
        const key = '2026-12-10';
        expect(dailySeed(key)).toBe(dailySeed(key));
        expect(dailySeed(key)).not.toBe(dailySeed('2026-12-11'));
        const a = createGame(dailyOptions(key));
        const b = createGame(dailyOptions(key));
        expect(a.rounds).toBe(DAILY_ROUNDS);
        expect(a.paytable).toBe('9/6');
        expect(a.double).toBe(false);
        expect(a.fixedBet).toBe(5);
        applyCommand(a, { type: 'deal', bet: 5 });
        applyCommand(b, { type: 'deal', bet: 5 });
        expect(a.cards).toEqual(b.cards);
        expect(dailyResultId(key)).toBe('video-poker-daily-2026-12-10');
    });

    it('10回で終わる', () => {
        const game = createGame(dailyOptions('2026-12-10'));
        while (game.phase !== 'over') {
            if (game.phase === 'ready') applyCommand(game, { type: 'deal', bet: 5 });
            else applyCommand(game, { type: 'draw', holds: [] });
        }
        expect(game.hand).toBe(10);
    });

    it('進み具合を読む：日付が違えば読まない。壊れた保存は、まだ遊んでいないものとして読む', () => {
        const key = '2026-12-10';
        expect(dailyStatus(null, key).status).toBe('new');
        expect(dailyStatus({ key, commands: [{ type: 'deal', bet: 5 }], hints: 0 }, key).status).toBe('playing');
        expect(dailyStatus({ key: '2026-12-09', commands: [] }, key).status).toBe('new');
        expect(dailyStatus({ key, done: { credits: 1200, hints: 1 } }, key)).toEqual({ status: 'done', entry: { key, done: { credits: 1200, hints: 1 } } });
        expect(dailyStatus('x', key).status).toBe('new');
        expect(dailyStatus({ key, done: {} }, key).status).toBe('new');
        expect(dailyStatus({ key, commands: 'x' }, key).status).toBe('new');
    });
});
