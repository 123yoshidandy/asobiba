import { describe, it, expect } from 'vitest';
import { MODE_IDS, SPEED_IDS } from '../public/js/game.js';
import { RULE, bestText, previousText, emptyStats, formatClock, formatScore, keyOf, normalizeStats, recordGame } from '../public/js/stats.js';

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
        const fixed = normalizeStats({ rule: RULE, played: -3, best: { 'classic.normal': { played: 2.9, bestScore: 'a', bestLength: 7 }, 'warp.easy': 4 } });
        expect(fixed.played).toBe(0);
        expect(fixed.best['classic.normal']).toEqual({ played: 2, bestScore: 0, bestLength: 7 });
        expect(fixed.best['warp.easy']).toEqual({ played: 0, bestScore: 0, bestLength: 0 });
    });

    it('速さの上がり方が変わる前の最高は、別に残して、新しく数え直す', () => {
        const old = { played: 5, best: { 'classic.normal': { played: 5, bestScore: 1230, bestLength: 20 } } };
        const stats = normalizeStats(old);
        expect(stats.played).toBe(5);
        expect(bestText(stats, 'classic', 'normal')).toBe('まだ遊んでいません');
        expect(previousText(stats, 'classic', 'normal')).toBe('前の速さのときの最高 1,230 点');
        expect(previousText(stats, 'warp', 'normal')).toBe('');
        expect(recordGame(stats, result({ score: 100, maxLength: 8 }))).toEqual({ best: true });
        // 保存して読み直しても、どちらも変わらない
        const again = normalizeStats(JSON.parse(JSON.stringify(stats)));
        expect(again).toEqual(stats);
        expect(again.previous['classic.normal']).toEqual({ bestScore: 1230, bestLength: 20 });
        expect(again.best['classic.normal'].bestScore).toBe(100);
    });

    it('表示：点は3桁区切り、時間は分:秒', () => {
        expect(formatScore(1234567)).toBe('1,234,567');
        expect(formatClock(7200)).toBe('2:00');
        expect(formatClock(3659)).toBe('1:00');
        expect(formatClock(-5)).toBe('0:00');
    });
});
