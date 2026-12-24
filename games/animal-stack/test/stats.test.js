import { describe, expect, it } from 'vitest';
import { emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';

describe('記録', () => {
    it('壊れた値でも、決まった形にする', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats({ bestCount: -3, versus: { easy: { win: 2 } } }).versus.easy).toEqual({ win: 2, lose: 0 });
    });

    it('ひとりは数と高さ、CPU 戦は勝ち負けを残す', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { mode: 'solo', bodies: [1, 2, 3], over: { loser: 0 }, height: 120.5 }).best).toBe(true);
        expect([stats.bestCount, stats.bestHeight]).toEqual([2, 120]);
        recordGame(stats, { mode: 'cpu', level: 'normal', bodies: [1], over: { loser: 1 }, height: 10 });
        recordGame(stats, { mode: 'cpu', level: 'normal', bodies: [1], over: { loser: 0 }, height: 10 });
        expect(stats.versus.normal).toEqual({ win: 1, lose: 1 });
        expect(stats.played).toBe(3);
    });
});
