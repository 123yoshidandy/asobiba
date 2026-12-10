import { describe, it, expect } from 'vitest';
import { MODE_IDS, SPEED_IDS } from '../public/js/game.js';
import { bestText, emptyStats, formatClock, formatScore, keyOf, normalizeStats, recordGame } from '../public/js/stats.js';

const result = (over) => ({ mode: 'classic', speed: 'normal', score: 0, maxLength: 3, ...over });

describe('記録', () => {
    it('はじめは空。モード 3 つ × 速さ 3 つの 9 通りを持つ', () => {
        const stats = emptyStats();
        expect(stats.played).toBe(0);
        expect(Object.keys(stats.best)).toHaveLength(MODE_IDS.length * SPEED_IDS.length);
        expect(bestText(stats, 'classic', 'normal')).toBe('まだ遊んでいません');
    });

    it('得点の高いときだけ最高を更新する（モード・速さごとに別）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result({ score: 120, maxLength: 9 }))).toEqual({ best: true });
        expect(recordGame(stats, result({ score: 80, maxLength: 14 }))).toEqual({ best: false });
        expect(recordGame(stats, result({ speed: 'hard', score: 50 }))).toEqual({ best: true });
        expect(recordGame(stats, result({ mode: 'warp', score: 10 }))).toEqual({ best: true });
        expect(stats.best[keyOf('classic', 'normal')]).toEqual({ played: 2, bestScore: 120, bestLength: 14 });
        expect(stats.best[keyOf('classic', 'hard')].bestScore).toBe(50);
        expect(stats.best[keyOf('warp', 'normal')].bestScore).toBe(10);
        expect(stats.played).toBe(4);
        expect(bestText(stats, 'classic', 'normal')).toBe('最高 120 点（長さ 14）');
    });

    it('得点 0 のゲームは、最高を更新しない（回数は数える）', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result())).toEqual({ best: false });
        expect(stats.best[keyOf('classic', 'normal')].played).toBe(1);
    });

    it('知らない組は、数えない', () => {
        const stats = emptyStats();
        expect(recordGame(stats, result({ mode: 'x' }))).toEqual({ best: false });
        expect(stats.played).toBe(0);
    });

    it('壊れた保存でも、決まった形に直す（投げない）', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        expect(normalizeStats('x')).toEqual(emptyStats());
        expect(normalizeStats({ best: 5 })).toEqual(emptyStats());
        const fixed = normalizeStats({ played: -3, best: { 'classic.normal': { played: 2.9, bestScore: 'a', bestLength: 7 }, 'warp.easy': 4 } });
        expect(fixed.played).toBe(0);
        expect(fixed.best['classic.normal']).toEqual({ played: 2, bestScore: 0, bestLength: 7 });
        expect(fixed.best['warp.easy']).toEqual({ played: 0, bestScore: 0, bestLength: 0 });
    });

    it('表示：点は3桁区切り、時間は分:秒', () => {
        expect(formatScore(1234567)).toBe('1,234,567');
        expect(formatClock(7200)).toBe('2:00');
        expect(formatClock(3659)).toBe('1:00');
        expect(formatClock(-5)).toBe('0:00');
    });
});
