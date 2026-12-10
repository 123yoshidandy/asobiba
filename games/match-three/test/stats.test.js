import { describe, it, expect } from 'vitest';
import { bestText, emptyStats, formatClock, normalizeSettings, normalizeStats, recordGame, unlockedStage } from '../public/js/stats.js';

describe('記録', () => {
    it('壊れた値でも、決まった形にそろう', () => {
        expect(normalizeStats(null)).toEqual(emptyStats());
        const stats = normalizeStats({ played: -3, score: { best: 'x' }, mission: { cleared: [3, 3, 99, 'a', 1], best: { 1: 500, 99: 1 } } });
        expect(stats.played).toBe(0);
        expect(stats.score.best).toBe(0);
        expect(stats.mission.cleared).toEqual([1, 3]);
        expect(stats.mission.best).toEqual({ 1: 500 });
    });

    it('スコアアタック・タイムアタックは、最高の得点と連鎖を残す', () => {
        const stats = emptyStats();
        expect(recordGame(stats, { mode: 'score', score: 1200, maxChain: 3 }).best).toBe(true);
        expect(recordGame(stats, { mode: 'score', score: 900, maxChain: 5 }).best).toBe(false);
        expect(stats.score).toEqual({ played: 2, best: 1200, bestChain: 5 });
        recordGame(stats, { mode: 'time', score: 400, maxChain: 2 });
        expect(stats.time.best).toBe(400);
        expect(stats.played).toBe(3);
    });

    it('ミッションは、クリアした面を残し、次の面が遊べるようになる（失敗は回数だけ）', () => {
        const stats = emptyStats();
        expect(unlockedStage(stats)).toBe(1);
        recordGame(stats, { mode: 'mission', stage: 1, score: 1500, outcome: 'failed' });
        expect(stats.mission.cleared).toEqual([]);
        expect(unlockedStage(stats)).toBe(1);
        expect(recordGame(stats, { mode: 'mission', stage: 1, score: 1600, outcome: 'cleared' }).best).toBe(true);
        expect(recordGame(stats, { mode: 'mission', stage: 1, score: 2000, outcome: 'cleared' }).best).toBe(false);
        expect(stats.mission.best[1]).toBe(2000);
        expect(unlockedStage(stats)).toBe(2);
        recordGame(stats, { mode: 'mission', stage: 10, score: 1, outcome: 'cleared' });
        expect(unlockedStage(stats)).toBe(10);
        expect(stats.mission.played).toBe(4);
    });

    it('表示の文字', () => {
        const stats = emptyStats();
        expect(bestText(stats, 'score')).toBe('まだ遊んでいません');
        recordGame(stats, { mode: 'score', score: 12340, maxChain: 4 });
        expect(bestText(stats, 'score')).toBe('最高 12,340 点（最大 4 連鎖）');
        expect(bestText(stats, 'mission', 1)).toBe('0 / 10 面クリア');
        expect(formatClock(60000)).toBe('1:00');
        expect(formatClock(59001)).toBe('1:00');
        expect(formatClock(0)).toBe('0:00');
    });

    it('設定は、決まった値にそろう', () => {
        expect(normalizeSettings({ mode: 'x', stage: 0 })).toEqual({ mode: 'score', stage: 1 });
        expect(normalizeSettings({ mode: 'time', stage: 7.9 })).toEqual({ mode: 'time', stage: 7 });
        expect(normalizeSettings({ mode: 'mission', stage: 99 })).toEqual({ mode: 'mission', stage: 10 });
    });
});
