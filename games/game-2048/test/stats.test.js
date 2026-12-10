import { describe, it, expect } from 'vitest';
import { emptyStats, normalizeStats, recordProgress, recordGame, formatScore } from '../public/js/stats.js';

describe('記録', () => {
    it('ベストの得点・最大のタイルは、ヒントも1手戻すも使わなかったときだけ更新する', () => {
        const stats = emptyStats();
        expect(recordProgress(stats, 'normal', { score: 120, tile: 64 })).toEqual({ score: true, tile: true });
        expect(recordProgress(stats, 'normal', { score: 100, tile: 64 })).toEqual({ score: false, tile: false });
        expect(recordProgress(stats, 'normal', { score: 500, tile: 128, assisted: true })).toEqual({ score: false, tile: false });
        expect(recordProgress(stats, 'normal', { score: 300, tile: 128 })).toEqual({ score: true, tile: true });
        expect(stats.normal).toEqual({ played: 0, won: 0, bestScore: 300, bestTile: 128 });
        expect(stats.easy.bestScore).toBe(0);
    });

    it('遊んだ数と勝った数は、終わったときに数える', () => {
        const stats = emptyStats();
        recordGame(stats, 'hard', { won: true });
        recordGame(stats, 'hard', { won: false });
        recordGame(stats, 'zzz', { won: false });
        expect(stats.hard).toMatchObject({ played: 2, won: 1 });
        expect(stats.normal).toMatchObject({ played: 1, won: 0 });
    });

    it('壊れた保存でも、決まった形にそろえる', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ normal: { played: 3, won: 'x', bestScore: -5, bestTile: 256 }, expert: { played: 9 } });
        expect(stats.normal).toEqual({ played: 3, won: 0, bestScore: 0, bestTile: 256 });
        expect(Object.keys(stats)).toEqual(['easy', 'normal', 'hard']);
    });

    it('得点を3桁ごとに区切る', () => {
        expect(formatScore(0)).toBe('0');
        expect(formatScore(20480)).toBe('20,480');
    });
});
