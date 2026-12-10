import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, formatTime } from '../public/js/stats.js';

describe('記録', () => {
    it('最短のタイムは、ヒントなしで上がったときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { won: true, piles: 1, ms: 90000, hints: 0 })).toEqual({ bestMs: true, fewest: true });
        expect(recordGame(stats, { won: true, piles: 1, ms: 95000, hints: 0 })).toEqual({ bestMs: false, fewest: false });
        expect(recordGame(stats, { won: true, piles: 1, ms: 60000, hints: 2 })).toEqual({ bestMs: false, fewest: false });
        expect(stats).toEqual({ played: 3, won: 3, bestMs: 90000, fewest: 1 });
    });

    it('行き詰まり・やめた回は、残った山の最少を比べる（ヒントなしのときだけ）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { won: false, piles: 9 })).toEqual({ bestMs: false, fewest: true });
        expect(recordGame(stats, { won: false, piles: 12 })).toEqual({ bestMs: false, fewest: false });
        expect(recordGame(stats, { won: false, piles: 5, hints: 1 })).toEqual({ bestMs: false, fewest: false });
        expect(recordGame(stats, { won: false, piles: 7 })).toEqual({ bestMs: false, fewest: true });
        expect(stats).toEqual({ played: 4, won: 0, bestMs: null, fewest: 7 });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats({ played: 3, won: 'x', bestMs: -1, fewest: 99 })).toEqual({ played: 3, won: 0, bestMs: null, fewest: null });
        expect(normalizeStats({ played: 5, won: 2, bestMs: 4000, fewest: 3 })).toEqual({ played: 5, won: 2, bestMs: 4000, fewest: 3 });
    });

    it('タイムを分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
