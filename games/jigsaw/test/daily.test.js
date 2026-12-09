import { describe, it, expect } from 'vitest';
import { jstDateKey, addDays, dateLabel, isDateKey, dailySeed, dailyResultId, dailyStatus, DAILY_COUNT } from '../public/js/daily.js';
import { createGame, applyCommand, trayPieces } from '../public/js/game.js';
import { createCut } from '../public/js/shape.js';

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

    it('ピース数は24で、絵・並び・切り口が、日付で決まる', () => {
        expect(DAILY_COUNT).toBe(24);
        const key = '2026-12-09';
        expect(dailySeed(key)).toBe(dailySeed(key));
        expect(dailySeed(key)).not.toBe(dailySeed('2026-12-10'));
        const a = createGame({ seed: dailySeed(key), count: DAILY_COUNT });
        const b = createGame({ seed: dailySeed(key), count: DAILY_COUNT });
        expect(a).toEqual(b);
        expect(a.count).toBe(24);
        expect(createGame({ seed: dailySeed('2026-12-10'), count: DAILY_COUNT }).order).not.toEqual(a.order);
        expect(dailyResultId(key)).toBe('jigsaw-daily-2026-12-09');
    });

    it('1年分の日付で、問題が作れて、全部はまる。絵は片寄らない', () => {
        let key = '2026-12-09';
        const pictures = new Set();
        for (let i = 0; i < 365; i++) {
            const game = createGame({ seed: dailySeed(key), count: DAILY_COUNT });
            pictures.add(game.picture);
            if (i % 30 === 0) {
                for (const piece of trayPieces(game)) applyCommand(game, { type: 'place', piece });
                expect(game.won).toBe(true);
                expect(createCut({ seed: dailySeed(key), cols: 6, rows: 4 })).toBeTruthy();
            }
            key = addDays(key, 1);
        }
        expect(pictures.size).toBe(10);
    });

    it('保存から、今日の進み具合を読む', () => {
        const key = '2026-12-09';
        expect(dailyStatus(null, key)).toEqual({ status: 'new', entry: null });
        expect(dailyStatus({ key: '2026-12-08', seed: 1, commands: [] }, key).status).toBe('new');
        expect(dailyStatus({ key, seed: -1, commands: [] }, key).status).toBe('new');
        expect(dailyStatus({ key, seed: 5, commands: [{ type: 'place', piece: 1 }], elapsed: 10 }, key).status).toBe('playing');
        expect(dailyStatus({ key, seed: 5, done: { ms: 90000, hints: 0 } }, key).status).toBe('done');
        expect(dailyStatus({ key, seed: 5, done: { ms: 'x' } }, key).status).toBe('new');
    });
});
