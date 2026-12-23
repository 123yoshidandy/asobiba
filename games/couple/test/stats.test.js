import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordGame, formatTime } from '../public/js/stats.js';

describe('記録', () => {
    it('手数とタイムの記録は、ヒントなしで上がったときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { won: true, moves: 70, ms: 90000, hints: 0 })).toEqual({ bestMoves: true, bestMs: true, noPlace: false });
        expect(recordGame(stats, { won: true, moves: 60, ms: 95000, hints: 0 })).toEqual({ bestMoves: true, bestMs: false, noPlace: false });
        expect(recordGame(stats, { won: true, moves: 50, ms: 60000, hints: 2 })).toEqual({ bestMoves: false, bestMs: false, noPlace: false });
        expect(recordGame(stats, { won: false })).toEqual({ bestMoves: false, bestMs: false, noPlace: false });
        expect(stats.free).toEqual({ played: 4, won: 3, bestMoves: 60, bestMs: 90000, noPlace: 0 });
    });

    it('難しさごとに分けて数える。難しさのないものは free の行', () => {
        const stats = emptyStats();
        recordGame(stats, { won: true, moves: 27, ms: 1000, difficulty: 'hard' });
        recordGame(stats, { won: false });
        expect(stats.hard).toMatchObject({ played: 1, won: 1 });
        expect(stats.free).toMatchObject({ played: 1, won: 0 });
        expect(stats.normal.played).toBe(0);
    });

    it('置かずに上がった回数は、ヒントなしのときだけ数える', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { won: true, moves: 26, ms: 1000, placed: 0, difficulty: 'easy' }).noPlace).toBe(true);
        recordGame(stats, { won: true, moves: 26, ms: 1000, placed: 0, hints: 1, difficulty: 'easy' });
        recordGame(stats, { won: true, moves: 27, ms: 1000, placed: 1, difficulty: 'easy' });
        expect(stats.easy.noPlace).toBe(1);
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ free: { played: 3, won: 'x', bestMoves: -1, bestMs: 5000 }, daily: { '2026-12-09': { moves: 60, ms: 5000 } } });
        expect(stats.free).toEqual({ played: 3, won: 0, bestMoves: null, bestMs: 5000, noPlace: 0 });
        expect(stats.daily).toBeUndefined();
    });

    it('タイムを分と秒で表す', () => {
        expect(formatTime(0)).toBe('0:00');
        expect(formatTime(125000)).toBe('2:05');
        expect(formatTime(3725000)).toBe('1:02:05');
    });
});
