import { describe, expect, it } from 'vitest';
import { jstDateKey, addDays, dateLabel, dailyStatus, dailyDone, dailyShareText } from '../client/js/daily.js';

describe('今日のパズル', () => {
    it('日付は日本時間で決まる（UTC の 15:00 で日が変わる）', () => {
        expect(jstDateKey(Date.UTC(2026, 11, 8, 14, 59))).toBe('2026-12-08');
        expect(jstDateKey(Date.UTC(2026, 11, 8, 15, 0))).toBe('2026-12-09');
        expect(jstDateKey(new Date(Date.UTC(2026, 11, 31, 16)))).toBe('2027-01-01');
    });

    it('暦で日を数える（月・年・うるう年をまたぐ）', () => {
        expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
        expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
        expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
        expect(dateLabel('2026-01-05')).toBe('1月5日');
    });

    it('その日の状態：まだ・解きかけ・解いた（ほかの日の保存や壊れた保存は「まだ」）', () => {
        const key = '2026-12-08';
        expect(dailyStatus(null, key)).toBe('new');
        expect(dailyStatus('x', key)).toBe('new');
        expect(dailyStatus({ key, setup: { mode: 'daily' }, commands: [], t: 0 }, key)).toBe('playing');
        expect(dailyStatus({ key: '2026-12-07', setup: {}, commands: [] }, key)).toBe('new');
        const done = dailyDone(key, { total: 200000, penaltyMs: 15000, hints: 1, times: [40000, 60000, 100000], difficulties: ['easy', 'normal', 'hard'] });
        expect(dailyStatus(done, key)).toBe('done');
        expect(dailyStatus({ key, done: { total: 'x' } }, key)).toBe('new');
    });

    it('共有の文は日付・時間・ヒント・連続を並べる', () => {
        const done = dailyDone('2026-12-08', { total: 200000, penaltyMs: 15000, hints: 1, times: [40000, 60000, 100000], difficulties: ['easy', 'normal', 'hard'] }).done;
        const text = dailyShareText({ title: '数独', key: '2026-12-08', done, streak: 3, labels: { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' }, url: 'https://example.com/sudoku/' });
        expect(text).toBe([
            '数独 今日のパズル 12月8日',
            '🧩 3問 3:20（ヒント1回）',
            'やさしい 0:40 / ふつう 1:00 / むずかしい 1:40',
            '🔥 3日連続',
            'https://example.com/sudoku/'
        ].join('\n'));
        expect(dailyShareText({ title: 'x', key: '2026-12-08', done: { ...done, hints: 0 }, streak: 1 })).not.toMatch(/連続|http/);
    });
});
